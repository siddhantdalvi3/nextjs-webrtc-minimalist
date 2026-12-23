import { Device } from "mediasoup-client";
import type { Consumer, Producer, Transport } from "mediasoup-client/types";
import { io, type Socket } from "socket.io-client";
import type {
	ChatEntry,
	ClientToServerEvents,
	ProducerInfo,
	Reply,
	Requests,
	ServerToClientEvents,
	Source,
} from "./signaling";

export interface ChatMessage extends ChatEntry {
	id: number;
	own: boolean;
}

export interface RemotePeer {
	id: string;
	/** Microphone and camera. */
	stream: MediaStream;
	hasVideo: boolean;
	muted: boolean;
	screen: MediaStream | null;
}

export interface RoomState {
	status: "offline" | "ready" | "joining" | "joined";
	roomId: string | null;
	camera: MediaStream | null;
	screen: MediaStream | null;
	hasMic: boolean;
	micOn: boolean;
	cameraOn: boolean;
	peers: RemotePeer[];
	messages: ChatMessage[];
}

export type Notify = (title: string, description?: string, isError?: boolean) => void;

interface RemoteTrack extends ProducerInfo {
	consumer: Consumer;
}

const REQUEST_TIMEOUT_MS = 10_000;

const EMPTY_ROOM = {
	roomId: null,
	camera: null,
	screen: null,
	hasMic: false,
	micOn: false,
	cameraOn: false,
	peers: [],
	messages: [],
} satisfies Omit<RoomState, "status">;

export const INITIAL_STATE: RoomState = { status: "offline", ...EMPTY_ROOM };

/** Thrown when the user leaves while a join is still running. */
class LeftRoomError extends Error {}

function messageOf(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

/** Everything a participant does in a room: signaling, media and chat. */
export class RoomClient {
	private state = INITIAL_STATE;
	private listeners = new Set<() => void>();
	private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
	private device: Device | null = null;
	private sendTransport: Transport | null = null;
	private receiveTransport: Transport | null = null;
	private producers = new Map<Source, Producer>();
	private remoteTracks = new Map<string, RemoteTrack>();
	private announced = new Map<string, ProducerInfo>();
	private streams = new Map<string, MediaStream>();
	private peerIds = new Set<string>();
	private nextMessageId = 0;
	/** Changes on every join and leave, so that late answers can be ignored. */
	private session = 0;

	constructor(private notify: Notify) {}

	// --- State for React ---

	getState = () => this.state;

	subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => void this.listeners.delete(listener);
	};

	private update(change: Partial<RoomState>) {
		this.state = { ...this.state, ...change };
		this.listeners.forEach((listener) => listener());
	}

	// --- Connection ---

	connect() {
		const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
			transports: ["websocket"],
		});
		this.socket = socket;

		socket.on("connect", () => this.update({ status: "ready" }));
		socket.on("disconnect", () => {
			const wasInRoom = this.state.status === "joined" || this.state.status === "joining";
			this.reset("offline");
			if (wasInRoom) this.notify("Connection lost", "Join the room again.", true);
		});

		socket.on("peerJoined", (peerId) => {
			this.peerIds.add(peerId);
			this.updatePeers();
		});
		socket.on("peerLeft", (peerId) => {
			this.peerIds.delete(peerId);
			for (const info of [...this.announced.values()]) {
				if (info.peerId === peerId) this.removeRemoteTrack(info.producerId);
			}
			this.streams.delete(`${peerId}:main`);
			this.streams.delete(`${peerId}:screen`);
			this.updatePeers();
		});
		socket.on("producerAdded", (info) => void this.receive(info));
		socket.on("producerPaused", ({ producerId, paused }) => {
			const info = this.announced.get(producerId);
			if (info) info.paused = paused;
			const track = this.remoteTracks.get(producerId);
			if (track) track.paused = paused;
			this.updatePeers();
		});
		socket.on("producerClosed", (producerId) => {
			this.removeRemoteTrack(producerId);
			this.updatePeers();
		});
		socket.on("chat", (entry) => this.addMessage(entry, false));
	}

	disconnect() {
		this.reset("offline");
		this.socket?.removeAllListeners();
		this.socket?.disconnect();
		this.socket = null;
	}

	private async request<Name extends keyof Requests>(
		name: Name,
		data: Requests[Name][0],
	): Promise<Requests[Name][1]> {
		if (!this.socket?.connected) throw new Error("Not connected to the server");
		// Socket.IO cannot infer the types from a generic event name.
		const socket = this.socket as unknown as Socket;
		const reply: Reply<Requests[Name][1]> = await socket
			.timeout(REQUEST_TIMEOUT_MS)
			.emitWithAck(name, data);
		if ("error" in reply) throw new Error(reply.error);
		return reply.data;
	}

	// --- Room ---

	async join(roomId: string) {
		if (this.state.status !== "ready") return;
		const session = ++this.session;
		const check = () => {
			if (session !== this.session) throw new LeftRoomError();
		};
		this.update({ status: "joining" });

		try {
			const room = await this.request("join", { roomId });
			check();
			room.peerIds.forEach((id) => this.peerIds.add(id));

			const device = await Device.factory();
			await device.load({ routerRtpCapabilities: room.rtpCapabilities });
			check();
			this.device = device;

			const [sendInfo, receiveInfo] = await Promise.all([
				this.request("createTransport", null),
				this.request("createTransport", null),
			]);
			check();
			this.sendTransport = this.prepareTransport(device.createSendTransport(sendInfo));
			this.receiveTransport = this.prepareTransport(device.createRecvTransport(receiveInfo));
			this.sendTransport.on("produce", ({ rtpParameters, appData }, done, fail) => {
				const source = appData.source as Source;
				const transportId = sendInfo.id;
				this.request("produce", { transportId, source, rtpParameters }).then(
					({ producerId }) => done({ id: producerId }),
					fail,
				);
			});

			this.update({ status: "joined", roomId });
			this.updatePeers();

			// Streams that were already there, plus any announced while joining.
			const known = new Map(room.producers.map((info) => [info.producerId, info]));
			this.announced.forEach((info, id) => known.set(id, info));
			known.forEach((info) => void this.receive(info));
		} catch (error) {
			if (session !== this.session) return;
			this.reset("ready");
			this.socket?.emit("leave", null, () => {});
			this.notify("Could not join the room", messageOf(error), true);
			return;
		}
		await this.startMedia(session);
	}

	leave() {
		this.reset(this.socket?.connected ? "ready" : "offline");
		if (this.socket?.connected) this.socket.emit("leave", null, () => {});
	}

	/** Stop all media and return to the state before joining. */
	private reset(status: RoomState["status"]) {
		this.session++;
		for (const stream of [this.state.camera, this.state.screen]) {
			stream?.getTracks().forEach((track) => track.stop());
		}
		this.producers.forEach((producer) => producer.track?.stop());
		this.producers.clear();
		this.remoteTracks.clear();
		this.announced.clear();
		this.streams.clear();
		this.peerIds.clear();
		// Closing a transport also closes its producers and consumers.
		this.sendTransport?.close();
		this.receiveTransport?.close();
		this.sendTransport = null;
		this.receiveTransport = null;
		this.device = null;
		this.update({ status, ...EMPTY_ROOM });
	}

	private prepareTransport(transport: Transport) {
		transport.on("connect", ({ dtlsParameters }, done, fail) => {
			this.request("connectTransport", { transportId: transport.id, dtlsParameters }).then(
				done,
				fail,
			);
		});
		transport.on("connectionstatechange", (state) => {
			if (state === "failed") {
				this.notify("Media connection failed", "Check the network or firewall.", true);
			}
		});
		return transport;
	}

	// --- Sending ---

	private async startMedia(session: number) {
		let stream: MediaStream;
		try {
			stream = await this.openCameraAndMic();
		} catch (error) {
			if (session === this.session) {
				this.notify("No camera or microphone", `You can still watch. ${messageOf(error)}`, true);
			}
			return;
		}
		if (session !== this.session) {
			stream.getTracks().forEach((track) => track.stop());
			return;
		}

		const [mic] = stream.getAudioTracks();
		const [camera] = stream.getVideoTracks();
		this.update({ camera: camera ? new MediaStream([camera]) : null });
		try {
			if (mic) {
				await this.send("mic", mic);
				this.update({ hasMic: true, micOn: true });
			}
			if (camera) {
				await this.send("camera", camera);
				this.update({ cameraOn: true });
			}
		} catch (error) {
			stream.getTracks().forEach((track) => track.stop());
			if (session === this.session) {
				this.notify("Could not send your media", messageOf(error), true);
			}
		}
	}

	/** Ask for both, then fall back to whichever device exists. */
	private async openCameraAndMic(): Promise<MediaStream> {
		if (!navigator.mediaDevices) throw new Error("The page needs HTTPS or localhost.");
		const { mediaDevices } = navigator;
		try {
			return await mediaDevices.getUserMedia({ audio: true, video: true });
		} catch (error) {
			if (error instanceof DOMException && error.name === "NotAllowedError") throw error;
			return mediaDevices
				.getUserMedia({ audio: true })
				.catch(() => mediaDevices.getUserMedia({ video: true }));
		}
	}

	private async send(source: Source, track: MediaStreamTrack) {
		if (!this.sendTransport) throw new LeftRoomError("You left the room");
		const producer = await this.sendTransport.produce({
			track,
			appData: { source },
			// The camera is sent in three sizes, so the server can pick one per viewer.
			encodings:
				source === "camera"
					? [
							{ scaleResolutionDownBy: 4, maxBitrate: 100_000 },
							{ scaleResolutionDownBy: 2, maxBitrate: 300_000 },
							{ scaleResolutionDownBy: 1, maxBitrate: 900_000 },
						]
					: undefined,
		});
		this.producers.set(source, producer);
		return producer;
	}

	private async togglePause(source: "mic" | "camera") {
		const producer = this.producers.get(source);
		if (!producer) return;
		const paused = !producer.paused;
		if (paused) producer.pause();
		else producer.resume();
		this.update(source === "mic" ? { micOn: !paused } : { cameraOn: !paused });
		try {
			await this.request("pauseProducer", { producerId: producer.id, paused });
		} catch (error) {
			this.notify("Could not update the call", messageOf(error), true);
		}
	}

	toggleMic = () => this.togglePause("mic");
	toggleCamera = () => this.togglePause("camera");

	toggleScreen = async () => {
		if (this.producers.has("screen")) return this.stopScreen();
		if (this.state.status !== "joined" || this.state.screen) return;
		const session = this.session;
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
		} catch {
			return; // The user closed the browser's dialog.
		}
		const [track] = stream.getVideoTracks();
		if (session !== this.session) return track.stop();

		this.update({ screen: stream });
		try {
			const producer = await this.send("screen", track);
			// Fires when sharing is stopped from the browser's own bar.
			producer.on("trackended", () => void this.stopScreen());
			if (track.readyState === "ended") await this.stopScreen();
		} catch (error) {
			track.stop();
			if (session !== this.session) return;
			this.update({ screen: null });
			this.notify("Could not share the screen", messageOf(error), true);
		}
	};

	private async stopScreen() {
		const producer = this.producers.get("screen");
		if (!producer) return;
		this.producers.delete("screen");
		producer.close();
		this.update({ screen: null });
		try {
			await this.request("closeProducer", { producerId: producer.id });
		} catch (error) {
			this.notify("Could not stop sharing", messageOf(error), true);
		}
	}

	// --- Receiving ---

	private async receive(info: ProducerInfo) {
		this.announced.set(info.producerId, info);
		const { device, receiveTransport: transport, session } = this;
		// Still joining: join() picks up everything in `announced`.
		if (!device || !transport || this.state.status !== "joined") return;

		const { producerId } = info;
		try {
			const { consumerId, kind, rtpParameters } = await this.request("consume", {
				transportId: transport.id,
				producerId,
				rtpCapabilities: device.recvRtpCapabilities,
			});
			if (session !== this.session) return;
			const consumer = await transport.consume({
				id: consumerId,
				producerId,
				kind,
				rtpParameters,
				// Keeps sound and picture of one person in sync, apart from their screen.
				streamId: `${info.peerId}:${info.source === "screen" ? "screen" : "main"}`,
			});
			if (session !== this.session || !this.announced.has(producerId)) {
				consumer.close();
				return;
			}
			this.remoteTracks.set(producerId, { ...info, consumer });
			this.streamOf(info).addTrack(consumer.track);
			this.updatePeers();
			await this.request("resumeConsumer", { consumerId });
		} catch (error) {
			if (session === this.session && this.announced.has(producerId)) {
				this.notify("Could not receive a stream", messageOf(error), true);
			}
		}
	}

	private streamOf({ peerId, source }: ProducerInfo) {
		const key = `${peerId}:${source === "screen" ? "screen" : "main"}`;
		const stream = this.streams.get(key) ?? new MediaStream();
		this.streams.set(key, stream);
		return stream;
	}

	private removeRemoteTrack(producerId: string) {
		this.announced.delete(producerId);
		const track = this.remoteTracks.get(producerId);
		if (!track) return;
		this.remoteTracks.delete(producerId);
		this.streamOf(track).removeTrack(track.consumer.track);
		track.consumer.close();
	}

	private updatePeers() {
		if (this.state.status !== "joined") return;
		const tracks = [...this.remoteTracks.values()];
		this.update({
			peers: [...this.peerIds].map((id) => {
				const own = tracks.filter((track) => track.peerId === id);
				const isActive = (source: Source) =>
					own.some((track) => track.source === source && !track.paused);
				const main: ProducerInfo = { producerId: "", peerId: id, source: "mic", paused: false };
				return {
					id,
					stream: this.streamOf(main),
					hasVideo: isActive("camera"),
					muted: !isActive("mic"),
					screen: isActive("screen") ? this.streamOf({ ...main, source: "screen" }) : null,
				};
			}),
		});
	}

	// --- Chat ---

	sendMessage = async (text: string) => {
		try {
			this.addMessage(await this.request("chat", { text }), true);
		} catch (error) {
			this.notify("Message not sent", messageOf(error), true);
		}
	};

	private addMessage(entry: ChatEntry, own: boolean) {
		if (this.state.status !== "joined") return;
		const message = { ...entry, own, id: this.nextMessageId++ };
		this.update({ messages: [...this.state.messages, message] });
	}
}
