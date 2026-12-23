import type { Consumer, Producer, Router, WebRtcTransport, Worker } from "mediasoup/types";
import type { Server, Socket } from "socket.io";
import {
	MAX_CHAT_LENGTH,
	MAX_ROOM_ID_LENGTH,
	type ClientToServerEvents,
	type ProducerInfo,
	type Requests,
	type ServerToClientEvents,
	type Source,
} from "../lib/signaling";
import { announcedAddress, maxIncomingBitrate, mediaCodecs, mediaPorts } from "./config";

type RoomServer = Server<ClientToServerEvents, ServerToClientEvents>;
type RoomSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

interface Peer {
	transports: Map<string, WebRtcTransport>;
	producers: Map<string, { producer: Producer; source: Source }>;
	consumers: Map<string, Consumer>;
}

interface Room {
	id: string;
	router: Router;
	peers: Map<string, Peer>;
}

const SOURCES: Source[] = ["mic", "camera", "screen"];

/** An error whose message can be shown to the user. */
class RequestError extends Error {}

function find<T>(items: Map<string, T>, id: string, name: string): T {
	const item = items.get(id);
	if (!item) throw new RequestError(`${name} not found`);
	return item;
}

function describe(peerId: string, { producer, source }: { producer: Producer; source: Source }) {
	return { producerId: producer.id, peerId, source, paused: producer.paused };
}

export function handleRooms(io: RoomServer, nextWorker: () => Worker) {
	// Rooms are stored as promises, so two people opening the same room at once share one router.
	const rooms = new Map<string, Promise<Room>>();

	function openRoom(id: string): Promise<Room> {
		let room = rooms.get(id);
		if (!room) {
			room = nextWorker()
				.createRouter({ mediaCodecs })
				.then((router) => ({ id, router, peers: new Map() }));
			rooms.set(id, room);
			room.catch(() => rooms.delete(id));
		}
		return room;
	}

	function closeIfEmpty(room: Room) {
		if (room.peers.size > 0) return;
		rooms.delete(room.id);
		room.router.close();
	}

	io.on("connection", (socket: RoomSocket) => {
		let current: { room: Room; peer: Peer } | null = null;
		let joining = false;

		function requireRoom() {
			if (!current) throw new RequestError("Join a room first");
			return current;
		}

		function leave() {
			if (!current) return;
			const { room, peer } = current;
			current = null;
			room.peers.delete(socket.id);
			// Closing a transport also closes its producers and consumers.
			peer.transports.forEach((transport) => transport.close());
			void socket.leave(room.id);
			io.to(room.id).emit("peerLeft", socket.id);
			closeIfEmpty(room);
		}

		/** Register a request handler that always replies, even if the handler throws. */
		function on<Name extends keyof Requests>(
			name: Name,
			handler: (
				data: Requests[Name][0],
			) => Requests[Name][1] | Promise<Requests[Name][1]>,
		) {
			const listener = async (
				data: Requests[Name][0],
				reply: (answer: { data: Requests[Name][1] } | { error: string }) => void,
			) => {
				if (typeof reply !== "function") return;
				try {
					reply({ data: await handler(data) });
				} catch (error) {
					if (!(error instanceof RequestError)) console.error(`${name} failed:`, error);
					reply({ error: error instanceof RequestError ? error.message : "Server error" });
				}
			};
			// Socket.IO cannot infer the listener type from a generic event name.
			(socket as unknown as Socket).on(name as string, listener);
		}

		on("join", async ({ roomId }) => {
			const id = typeof roomId === "string" ? roomId.trim() : "";
			if (!id || id.length > MAX_ROOM_ID_LENGTH) throw new RequestError("Invalid room name");
			if (joining) throw new RequestError("Already joining a room");

			joining = true;
			try {
				leave();
				const room = await openRoom(id);
				if (!socket.connected) {
					closeIfEmpty(room);
					throw new RequestError("Disconnected");
				}
				const peerIds = [...room.peers.keys()];
				const producers: ProducerInfo[] = [...room.peers].flatMap(([peerId, other]) =>
					[...other.producers.values()].map((entry) => describe(peerId, entry)),
				);
				const peer: Peer = {
					transports: new Map(),
					producers: new Map(),
					consumers: new Map(),
				};
				room.peers.set(socket.id, peer);
				current = { room, peer };
				await socket.join(room.id);
				socket.to(room.id).emit("peerJoined", socket.id);
				return { rtpCapabilities: room.router.rtpCapabilities, peerIds, producers };
			} finally {
				joining = false;
			}
		});

		on("leave", () => {
			leave();
			return null;
		});

		on("createTransport", async () => {
			const { room, peer } = requireRoom();
			if (peer.transports.size >= 2) throw new RequestError("Too many transports");
			const transport = await room.router.createWebRtcTransport({
				listenInfos: (["udp", "tcp"] as const).map((protocol) => ({
					protocol,
					ip: "0.0.0.0",
					announcedAddress,
					portRange: mediaPorts,
				})),
				enableUdp: true,
				enableTcp: true,
				preferUdp: true,
			});
			if (current?.peer !== peer) {
				transport.close();
				throw new RequestError("You left the room");
			}
			peer.transports.set(transport.id, transport);
			await transport.setMaxIncomingBitrate(maxIncomingBitrate);
			return {
				id: transport.id,
				iceParameters: transport.iceParameters,
				iceCandidates: transport.iceCandidates,
				dtlsParameters: transport.dtlsParameters,
			};
		});

		on("connectTransport", async ({ transportId, dtlsParameters }) => {
			const { peer } = requireRoom();
			await find(peer.transports, transportId, "Transport").connect({ dtlsParameters });
			return null;
		});

		on("produce", async ({ transportId, source, rtpParameters }) => {
			const { room, peer } = requireRoom();
			if (!SOURCES.includes(source)) throw new RequestError("Unknown source");
			if ([...peer.producers.values()].some((entry) => entry.source === source)) {
				throw new RequestError(`Already sending ${source}`);
			}
			const producer = await find(peer.transports, transportId, "Transport").produce({
				kind: source === "mic" ? "audio" : "video",
				rtpParameters,
			});
			const entry = { producer, source };
			peer.producers.set(producer.id, entry);
			socket.to(room.id).emit("producerAdded", describe(socket.id, entry));
			return { producerId: producer.id };
		});

		on("pauseProducer", async ({ producerId, paused }) => {
			const { room, peer } = requireRoom();
			const { producer } = find(peer.producers, producerId, "Producer");
			await (paused ? producer.pause() : producer.resume());
			socket.to(room.id).emit("producerPaused", { producerId, paused: producer.paused });
			return null;
		});

		on("closeProducer", ({ producerId }) => {
			const { room, peer } = requireRoom();
			find(peer.producers, producerId, "Producer").producer.close();
			peer.producers.delete(producerId);
			socket.to(room.id).emit("producerClosed", producerId);
			return null;
		});

		on("consume", async ({ transportId, producerId, rtpCapabilities }) => {
			const { room, peer } = requireRoom();
			const inRoom = [...room.peers.values()].some((other) => other.producers.has(producerId));
			if (!inRoom) throw new RequestError("Producer not found");
			if (!room.router.canConsume({ producerId, rtpCapabilities })) {
				throw new RequestError("This browser cannot play the stream");
			}
			// Start paused, so no video is lost before the browser is ready. The browser resumes it.
			const consumer = await find(peer.transports, transportId, "Transport").consume({
				producerId,
				rtpCapabilities,
				paused: true,
			});
			peer.consumers.set(consumer.id, consumer);
			consumer.observer.on("close", () => peer.consumers.delete(consumer.id));
			return {
				consumerId: consumer.id,
				kind: consumer.kind,
				rtpParameters: consumer.rtpParameters,
			};
		});

		on("resumeConsumer", async ({ consumerId }) => {
			const { peer } = requireRoom();
			await find(peer.consumers, consumerId, "Consumer").resume();
			return null;
		});

		on("chat", ({ text }) => {
			const { room } = requireRoom();
			const message = typeof text === "string" ? text.trim().slice(0, MAX_CHAT_LENGTH) : "";
			if (!message) throw new RequestError("Message is empty");
			const entry = { peerId: socket.id, text: message, timestamp: Date.now() };
			socket.to(room.id).emit("chat", entry);
			return entry;
		});

		socket.on("disconnect", leave);
	});
}
