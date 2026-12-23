import type { RouterRtpCodecCapability } from "mediasoup/types";
import { availableParallelism, networkInterfaces } from "node:os";

/**
 * Address the browsers send their media to. Behind NAT or in a container, set ANNOUNCED_IP to an
 * address that the participants can reach.
 */
export const announcedAddress =
	process.env.ANNOUNCED_IP ||
	Object.values(networkInterfaces())
		.flat()
		.find((address) => address?.family === "IPv4" && !address.internal)?.address ||
	"127.0.0.1";

export const workerCount = availableParallelism();

/** Open this range for UDP and TCP on the server's firewall. */
export const mediaPorts = { min: 40000, max: 49999 };

export const maxIncomingBitrate = 1_500_000;

export const mediaCodecs: RouterRtpCodecCapability[] = [
	{ kind: "audio", mimeType: "audio/opus", clockRate: 48000, channels: 2 },
	{ kind: "video", mimeType: "video/VP8", clockRate: 90000 },
];
