import type { Server as SocketIOServer, Socket } from "socket.io";
import type * as mediasoup from "mediasoup";
import {
	// plainTransportOptions, // If needed later
	roomStateStructure,
	peerStateStructure,
	config,
} from "../mediasoup.config"; // Import mediasoup configurations

type WorkerGetter = () => mediasoup.types.Worker;
type RoomMap = Map<string, RoomState>; // roomId -> RoomState
type PeerMap = Map<string, PeerState>; // socket.id -> PeerState

interface RoomState {
	id: string;
	router: mediasoup.types.Router;
	peers: Set<string>; // Set of socket.ids
	audioLevelObserver?: mediasoup.types.AudioLevelObserver; // Optional
	// Add other room-specific state if needed
}

interface PeerState {
	id: string; // socket.id
	roomId: string | null;
	mediasoupPeer: {
		transports: Map<string, mediasoup.types.Transport>;
		producers: Map<string, mediasoup.types.Producer>;
		consumers: Map<string, mediasoup.types.Consumer>;
		dataProducers: Map<string, mediasoup.types.DataProducer>;
		dataConsumers: Map<string, mediasoup.types.DataConsumer>;
	};
}

// --- In-memory state (replace with DB/Redis for production) ---
const rooms: RoomMap = new Map();
const peers: PeerMap = new Map();

// --- Main WebSocket Connection Handler ---
export function WebsocketConnection(
	io: SocketIOServer,
	getWorker: WorkerGetter
) {
	console.log("Setting up Socket.IO connection handler with mediasoup");

	io.on("connection", (socket: Socket) => {
		console.log(`User connected: ${socket.id}`);

		// Initialize peer state
		const peer: PeerState = {
			id: socket.id,
			roomId: null,
			mediasoupPeer: {
				transports: new Map(),
				producers: new Map(),
				consumers: new Map(),
				dataProducers: new Map(),
				dataConsumers: new Map(),
			},
		};
		peers.set(socket.id, peer);

		// --- Mediasoup Setup Handlers ---

		// Client requests router RTP capabilities before joining
		socket.on("getRouterRtpCapabilities", (callback) => {
			const room = findRoomByPeerId(socket.id); // Find room if already joined
			if (room) {
				console.log(
					`[${socket.id}] requested router capabilities for room ${room.id}`
				);
				safeCallback(callback, null, room.router.rtpCapabilities);
			} else {
				// If not in a room, we need a temporary router or handle this differently
				// Option 1: Create a temporary router (less efficient)
				// Option 2: Require joining a room first (better)
				// For now, let's assume client joins a room before this, or handle error
				console.warn(
					`[${socket.id}] requested router capabilities but is not in a room.`
				);
				// Create temporary router just to get capabilities (less ideal)
				getWorker()
					.createRouter({ mediaCodecs: config.mediasoup.router.mediaCodecs })
					.then((tempRouter) => {
						safeCallback(callback, null, tempRouter.rtpCapabilities);
						tempRouter.close(); // Close it immediately
					})
					.catch((error) => {
						console.error(
							`[${socket.id}] Error creating temporary router for capabilities:`,
							error
						);
						safeCallback(callback, {
							message: "Could not get router capabilities",
						});
					});
				// safeCallback(callback, { message: 'Must join a room first to get capabilities' });
			}
		});

		// --- Room Management ---
		socket.on("join-room", async (roomId: string, callback) => {
			console.log(`[${socket.id}] attempting to join room ${roomId}`);
			if (peer.roomId === roomId) {
				console.warn(`[${socket.id}] already in room ${roomId}`);
				return safeCallback(callback, { message: "Already in this room" });
			}
			if (peer.roomId) {
				console.log(`[${socket.id}] leaving previous room ${peer.roomId}`);
				await leaveRoom(socket.id); // Leave current room first
			}

			try {
				let room = rooms.get(roomId);
				let isNewRoom = false;
				if (!room) {
					console.log(`[${socket.id}] creating new room ${roomId}`);
					const worker = getWorker();
					const router = await worker.createRouter({
						mediaCodecs: config.mediasoup.router.mediaCodecs,
					});
					room = { id: roomId, router, peers: new Set() };
					rooms.set(roomId, room);
					isNewRoom = true;
					console.log(
						`[${socket.id}] room ${roomId} created with router ${router.id}`
					);
				} else {
					console.log(
						`[${socket.id}] joining existing room ${roomId} with router ${room.router.id}`
					);
				}

				peer.roomId = roomId;
				room.peers.add(socket.id);
				socket.join(roomId); // Join Socket.IO room

				// Notify others in the room (excluding self)
				socket.to(roomId).emit("peer-joined", { peerId: socket.id });

				// Send existing peers in the room to the new joiner
				const existingPeerIds = Array.from(room.peers).filter(
					(peerId) => peerId !== socket.id
				);

				console.log(
					`[${socket.id}] joined room ${roomId}. Existing peers:`,
					existingPeerIds
				);
				safeCallback(callback, null, { peerIds: existingPeerIds });
			} catch (error) {
				console.error(`[${socket.id}] error joining room ${roomId}:`, error);
				if (error instanceof Error) {
					safeCallback(callback, {
						message: `Error joining room: ${error.message}`,
					});
				}
				// Clean up if partially joined
				await leaveRoom(socket.id);
			}
		});

		// --- WebRTC Transport Handling ---
		socket.on(
			"createWebRtcTransport",
			async ({ producing, consuming }, callback) => {
				const room = findRoomByPeerId(socket.id);
				if (!room) return safeCallback(callback, { message: "Not in a room" });

				console.log(
					`[${socket.id}] requesting to create transport (producing: ${producing}, consuming: ${consuming})`
				);

				try {
					const transport = await room.router.createWebRtcTransport({
						...config.mediasoup.webRtcTransport, // Use options from config
						appData: { peerId: socket.id, producing, consuming }, // Store peer ID
					});
					peer.mediasoupPeer.transports.set(transport.id, transport);

					transport.on("dtlsstatechange", (dtlsState) => {
						if (dtlsState === "closed") {
							console.log(
								`[${socket.id}] transport ${transport.id} DTLS closed`
							);
							transport.close(); // Ensure transport is closed fully
							peer.mediasoupPeer.transports.delete(transport.id);
						}
					});

					// transport.on('routerclose') // Handle router closing if needed

					console.log(`[${socket.id}] created transport ${transport.id}`);
					safeCallback(callback, null, {
						id: transport.id,
						iceParameters: transport.iceParameters,
						iceCandidates: transport.iceCandidates,
						dtlsParameters: transport.dtlsParameters,
						sctpParameters: transport.sctpParameters, // Include if using DataChannels via SCTP
					});
				} catch (error) {
					console.error(`[${socket.id}] error creating transport:`, error);
					if (error instanceof Error) {
						safeCallback(callback, {
							message: `Error creating transport: ${error.message}`,
						});
					}
				}
			}
		);

		socket.on(
			"connectWebRtcTransport",
			async ({ transportId, dtlsParameters }, callback) => {
				const transport = peer.mediasoupPeer.transports.get(transportId);
				if (!transport)
					return safeCallback(callback, {
						message: `Transport ${transportId} not found`,
					});

				console.log(`[${socket.id}] connecting transport ${transportId}`);
				try {
					await transport.connect({ dtlsParameters });
					console.log(`[${socket.id}] transport ${transportId} connected`);
					safeCallback(callback, null); // Success
				} catch (error) {
					console.error(
						`[${socket.id}] error connecting transport ${transportId}:`,
						error
					);
					if (error instanceof Error) {
						safeCallback(callback, {
							message: `Error connecting transport: ${error.message}`,
						});
					}
				}
			}
		);

		// --- Producer Handling ---
		socket.on(
			"produce",
			async ({ transportId, kind, rtpParameters, appData }, callback) => {
				const room = findRoomByPeerId(socket.id);
				if (!room) return safeCallback(callback, { message: "Not in a room" });

				const transport = peer.mediasoupPeer.transports.get(transportId);
				if (!transport)
					return safeCallback(callback, {
						message: `Transport ${transportId} not found`,
					});

				console.log(
					`[${socket.id}] producing ${kind} via transport ${transportId}`
				);
				try {
					const producer = await transport.produce({
						kind,
						rtpParameters,
						appData: { ...appData, peerId: socket.id, transportId }, // Merge appData
					});
					peer.mediasoupPeer.producers.set(producer.id, producer);

					producer.on("transportclose", () => {
						console.log(
							`[${socket.id}] producer ${producer.id} transport closed`
						);
						producer.close();
						peer.mediasoupPeer.producers.delete(producer.id);
						// Notify room members that producer is gone? (Optional)
						socket.to(room.id).emit("producer-closed", {
							peerId: socket.id,
							producerId: producer.id,
						});
					});

					// producer.on('score', (score) => { /* Handle producer score */ });
					// producer.on('videoorientationchange')

					console.log(
						`[${socket.id}] created producer ${producer.id} (${kind})`
					);

					// Inform other peers in the room about the new producer
					socket.to(room.id).emit("new-producer", {
						peerId: socket.id,
						producerId: producer.id,
						kind: producer.kind,
						type: producer.type, // e.g., 'simple', 'simulcast', 'svc'
						appData: producer.appData,
						// Potentially send producer.rtpParameters if needed by consumers? Usually not.
					});

					safeCallback(callback, null, { id: producer.id }); // Return new producer ID
				} catch (error) {
					console.error(`[${socket.id}] error producing ${kind}:`, error);
					if (error instanceof Error) {
						safeCallback(callback, {
							message: `Error producing ${kind}: ${error.message}`,
						});
					}
				}
			}
		);

		// --- Consumer Handling ---
		socket.on(
			"consume",
			async (
				{ consumerTransportId, producerId, rtpCapabilities },
				callback
			) => {
				const room = findRoomByPeerId(socket.id);
				if (!room) return safeCallback(callback, { message: "Not in a room" });

				const consumerTransport =
					peer.mediasoupPeer.transports.get(consumerTransportId);
				if (!consumerTransport)
					return safeCallback(callback, {
						message: `Consumer transport ${consumerTransportId} not found`,
					});

				// Find the producerPeer and the producer itself
				let producerPeer: PeerState | undefined;
				let producer: mediasoup.types.Producer | undefined;
				for (const p of peers.values()) {
					producer = p.mediasoupPeer.producers.get(producerId);
					if (producer) {
						producerPeer = p;
						break;
					}
				}

				if (!producer || !producerPeer) {
					return safeCallback(callback, {
						message: `Producer ${producerId} not found`,
					});
				}

				// Check if the router can consume the requested producer
				if (
					!room.router.canConsume({ producerId: producer.id, rtpCapabilities })
				) {
					console.error(`[${socket.id}] cannot consume producer ${producerId}`);
					return safeCallback(callback, {
						message: `Cannot consume producer ${producerId}`,
					});
				}

				console.log(
					`[${socket.id}] consuming producer ${producerId} from peer ${producerPeer.id}`
				);
				try {
					const consumer = await consumerTransport.consume({
						producerId: producer.id,
						rtpCapabilities,
						paused: producer.kind === "video", // Start video paused? Common practice
						appData: {
							peerId: socket.id,
							producerPeerId: producerPeer.id,
							producerId: producer.id,
						},
					});
					peer.mediasoupPeer.consumers.set(consumer.id, consumer);

					consumer.on("transportclose", () => {
						console.log(
							`[${socket.id}] consumer ${consumer.id} transport closed`
						);
						consumer.close();
						peer.mediasoupPeer.consumers.delete(consumer.id);
					});
					consumer.on("producerclose", () => {
						console.log(
							`[${socket.id}] consumer ${consumer.id} producer closed`
						);
						consumer.close();
						peer.mediasoupPeer.consumers.delete(consumer.id);
						// Notify the client that this consumer is gone
						socket.emit("consumer-closed", { consumerId: consumer.id });
					});
					// consumer.on('producerpause', () => { /* Notify client */ socket.emit('consumer-paused', { consumerId: consumer.id }) });
					// consumer.on('producerresume', () => { /* Notify client */ socket.emit('consumer-resumed', { consumerId: consumer.id }) });
					// consumer.on('score', (score) => { /* Handle consumer score */ });
					// consumer.on('layerschange', (layers) => { /* Handle layers change */ });

					console.log(
						`[${socket.id}] created consumer ${consumer.id} for producer ${producerId}`
					);
					safeCallback(callback, null, {
						id: consumer.id,
						producerId: consumer.producerId,
						kind: consumer.kind,
						rtpParameters: consumer.rtpParameters,
						// paused: consumer.paused, // Let client know initial state
					});

					// If initially paused, request a key frame from the producer
					if (consumer.paused) {
						// await consumer.resume(); // Resume on server side immediately? Or let client control?
						// console.log(`[${socket.id}] requesting key frame for paused consumer ${consumer.id}`);
						// await producer.requestKeyFrame(); // Maybe request later when client resumes?
					}
				} catch (error) {
					console.error(
						`[${socket.id}] error consuming producer ${producerId}:`,
						error
					);
					if (error instanceof Error) {
						safeCallback(callback, {
							message: `Error consuming: ${error.message}`,
						});
					}
				}
			}
		);

		// --- Data Producer/Consumer Handling (Chat Example) ---
		socket.on(
			"produceData",
			async (
				{ transportId, sctpStreamParameters, label, protocol, appData },
				callback
			) => {
				const room = findRoomByPeerId(socket.id);
				if (!room) return safeCallback(callback, { message: "Not in a room" });
				const transport = peer.mediasoupPeer.transports.get(transportId);
				if (!transport)
					return safeCallback(callback, {
						message: `Transport ${transportId} not found`,
					});

				console.log(
					`[${socket.id}] producing data (label: ${label}) via transport ${transportId}`
				);
				try {
					const dataProducer = await transport.produceData({
						sctpStreamParameters,
						label,
						protocol,
						appData: { ...appData, peerId: socket.id, transportId },
					});
					peer.mediasoupPeer.dataProducers.set(dataProducer.id, dataProducer);

					dataProducer.on("transportclose", () => {
						console.log(
							`[${socket.id}] dataProducer ${dataProducer.id} transport closed`
						);
						dataProducer.close();
						peer.mediasoupPeer.dataProducers.delete(dataProducer.id);
						socket.to(room.id).emit("dataProducer-closed", {
							peerId: socket.id,
							dataProducerId: dataProducer.id,
						});
					});

					console.log(
						`[${socket.id}] created dataProducer ${dataProducer.id} (label: ${label})`
					);
					socket.to(room.id).emit("newDataProducer", {
						peerId: socket.id,
						dataProducerId: dataProducer.id,
						label: dataProducer.label,
						protocol: dataProducer.protocol,
						sctpStreamParameters: dataProducer.sctpStreamParameters,
						appData: dataProducer.appData,
					});
					safeCallback(callback, null, { id: dataProducer.id });
				} catch (error) {
					console.error(`[${socket.id}] error producing data:`, error);
					if (error instanceof Error) {
						safeCallback(callback, {
							message: `Error producing data: ${error.message}`,
						});
					}
				}
			}
		);

		socket.on(
			"consumeData",
			async ({ consumerTransportId, dataProducerId }, callback) => {
				const room = findRoomByPeerId(socket.id);
				if (!room) return safeCallback(callback, { message: "Not in a room" });
				const consumerTransport =
					peer.mediasoupPeer.transports.get(consumerTransportId);
				if (!consumerTransport)
					return safeCallback(callback, {
						message: `Consumer transport ${consumerTransportId} not found`,
					});

				let dataProducerPeer: PeerState | undefined;
				let dataProducer: mediasoup.types.DataProducer | undefined;
				for (const p of peers.values()) {
					dataProducer = p.mediasoupPeer.dataProducers.get(dataProducerId);
					if (dataProducer) {
						dataProducerPeer = p;
						break;
					}
				}
				if (!dataProducer || !dataProducerPeer)
					return safeCallback(callback, {
						message: `DataProducer ${dataProducerId} not found`,
					});

				console.log(
					`[${socket.id}] consuming dataProducer ${dataProducerId} from peer ${dataProducerPeer.id}`
				);
				try {
					const dataConsumer = await consumerTransport.consumeData({
						dataProducerId: dataProducer.id,
						appData: {
							peerId: socket.id,
							dataProducerPeerId: dataProducerPeer.id,
							dataProducerId: dataProducer.id,
						},
					});
					peer.mediasoupPeer.dataConsumers.set(dataConsumer.id, dataConsumer);

					dataConsumer.on("transportclose", () => {
						/* ... close dataConsumer ... */ peer.mediasoupPeer.dataConsumers.delete(
							dataConsumer.id
						);
					});
					dataConsumer.on("dataproducerclose", () => {
						console.log(
							`[${socket.id}] dataConsumer ${dataConsumer.id} dataProducer closed`
						);
						dataConsumer.close();
						peer.mediasoupPeer.dataConsumers.delete(dataConsumer.id);
						socket.emit("dataConsumer-closed", {
							dataConsumerId: dataConsumer.id,
						});
					});

					console.log(
						`[${socket.id}] created dataConsumer ${dataConsumer.id} for dataProducer ${dataProducerId}`
					);
					safeCallback(callback, null, {
						id: dataConsumer.id,
						dataProducerId: dataConsumer.dataProducerId,
						label: dataConsumer.label,
						protocol: dataConsumer.protocol,
						sctpStreamParameters: dataConsumer.sctpStreamParameters,
					});
				} catch (error) {
					console.error(
						`[${socket.id}] error consuming dataProducer ${dataProducerId}:`,
						error
					);
					if (error instanceof Error) {
						safeCallback(callback, {
							message: `Error consuming data: ${error.message}`,
						});
					}
				}
			}
		);

		// --- Other Control Messages ---
		socket.on("resumeConsumer", async ({ consumerId }, callback) => {
			const consumer = peer.mediasoupPeer.consumers.get(consumerId);
			if (!consumer)
				return safeCallback(callback, {
					message: `Consumer ${consumerId} not found`,
				});
			console.log(`[${socket.id}] resuming consumer ${consumerId}`);
			try {
				await consumer.resume();
				safeCallback(callback, null);
			} catch (error) {
				console.error(
					`[${socket.id}] error resuming consumer ${consumerId}:`,
					error
				);
				if (error instanceof Error) {
					safeCallback(callback, {
						message: `Error resuming: ${error.message}`,
					});
				}
			}
		});
		// Add handlers for pauseConsumer, closeProducer, etc. if needed

		// --- Disconnection Handling ---
		socket.on("disconnect", (reason) => {
			console.log(`User disconnected: ${socket.id}, Reason: ${reason}`);
			leaveRoom(socket.id); // Ensure cleanup on disconnect
			peers.delete(socket.id);
			console.log("Remaining peers:", Array.from(peers.keys()));
		});

		socket.on("leave-room", async (callback) => {
			console.log(`[${socket.id}] requested to leave room`);
			await leaveRoom(socket.id);
			safeCallback(callback, null);
		});
	}); // End io.on('connection')

	// --- Helper Functions ---

	async function leaveRoom(socketId: string) {
		const peer = peers.get(socketId);
		if (!peer || !peer.roomId) return; // Not in a room or peer not found

		const roomId = peer.roomId;
		console.log(`[${socketId}] leaving room ${roomId}`);
		peer.roomId = null;

		// Close all mediasoup objects associated with this peer
		peer.mediasoupPeer.transports.forEach((t) => t.close());
		peer.mediasoupPeer.producers.forEach((p) => p.close());
		peer.mediasoupPeer.consumers.forEach((c) => c.close());
		peer.mediasoupPeer.dataProducers.forEach((dp) => dp.close());
		peer.mediasoupPeer.dataConsumers.forEach((dc) => dc.close());
		peer.mediasoupPeer = {
			// Reset state
			transports: new Map(),
			producers: new Map(),
			consumers: new Map(),
			dataProducers: new Map(),
			dataConsumers: new Map(),
		};

		const room = rooms.get(roomId);
		if (room) {
			room.peers.delete(socketId);
			io.to(roomId).emit("peer-left", { peerId: socketId }); // Notify others

			if (room.peers.size === 0) {
				console.log(
					`Room ${roomId} is now empty, closing router ${room.router.id}`
				);
				room.router.close();
				rooms.delete(roomId);
			} else {
				console.log(
					`Peers remaining in room ${roomId}:`,
					Array.from(room.peers)
				);
			}
		}

		// Leave Socket.IO room
		io.sockets.sockets.get(socketId)?.leave(roomId);
	}

	function findRoomByPeerId(socketId: string): RoomState | undefined {
		const peer = peers.get(socketId);
		return peer?.roomId ? rooms.get(peer.roomId) : undefined;
	}

	function safeCallback(
		callback: (...args: any[]) => void,
		error: any,
		data?: any
	) {
		if (typeof callback === "function") {
			if (error) {
				console.error("Callback error:", error);
				callback({ error: error.message || "An unknown error occurred" });
			} else {
				callback(null, data);
			}
		} else {
			console.warn("Attempted to use callback but it wasn't a function.");
		}
	}
}
