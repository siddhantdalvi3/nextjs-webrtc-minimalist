import type {
	DtlsParameters,
	RtpCapabilities,
	RtpParameters,
	TransportOptions,
} from "mediasoup-client/types";

/** Messages between browser and server. Both sides use these types. */

export type Source = "mic" | "camera" | "screen";

export interface ProducerInfo {
	producerId: string;
	peerId: string;
	source: Source;
	paused: boolean;
}

export interface ChatEntry {
	peerId: string;
	text: string;
	timestamp: number;
}

export type TransportInfo = Pick<
	TransportOptions,
	"id" | "iceParameters" | "iceCandidates" | "dtlsParameters"
>;

/** Event name -> [data sent, data returned]. */
export interface Requests {
	join: [
		{ roomId: string },
		{ rtpCapabilities: RtpCapabilities; peerIds: string[]; producers: ProducerInfo[] },
	];
	leave: [null, null];
	createTransport: [null, TransportInfo];
	connectTransport: [{ transportId: string; dtlsParameters: DtlsParameters }, null];
	produce: [
		{ transportId: string; source: Source; rtpParameters: RtpParameters },
		{ producerId: string },
	];
	pauseProducer: [{ producerId: string; paused: boolean }, null];
	closeProducer: [{ producerId: string }, null];
	consume: [
		{ transportId: string; producerId: string; rtpCapabilities: RtpCapabilities },
		{ consumerId: string; kind: "audio" | "video"; rtpParameters: RtpParameters },
	];
	resumeConsumer: [{ consumerId: string }, null];
	chat: [{ text: string }, ChatEntry];
}

export type Reply<T> = { data: T } | { error: string };

export type ClientToServerEvents = {
	[Name in keyof Requests]: (
		data: Requests[Name][0],
		reply: (answer: Reply<Requests[Name][1]>) => void,
	) => void;
};

export interface ServerToClientEvents {
	peerJoined: (peerId: string) => void;
	peerLeft: (peerId: string) => void;
	producerAdded: (producer: ProducerInfo) => void;
	producerPaused: (change: { producerId: string; paused: boolean }) => void;
	producerClosed: (producerId: string) => void;
	chat: (entry: ChatEntry) => void;
}

export const MAX_CHAT_LENGTH = 2000;
export const MAX_ROOM_ID_LENGTH = 64;
