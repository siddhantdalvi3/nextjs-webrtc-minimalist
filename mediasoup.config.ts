import {
	RtpCodecCapability,
	TransportListenInfo,
	WorkerLogTag,
} from "mediasoup/types";
import os from "os";

import { networkInterfaces } from "os";
const ifaces = networkInterfaces();

let announcedIp = "";

Object.keys(ifaces).forEach((ifname) => {
	ifaces[ifname]?.forEach((iface) => {
		if (!iface.address.includes("::")) announcedIp = iface.address;
	});
});

const config = {
	listenIp: "0.0.0.0",
	listenPort: 3016,
	mediasoup: {
		numWorkers: Object.keys(os.cpus()).length,
		worker: {
			rtcMinPort: 10000,
			rtcMaxPort: 10100,
			logLevel: "debug",
			logTags: ["info", "ice", "dtls", "rtp", "srtp", "rtcp"] as WorkerLogTag[],
		},
		router: {
			mediaCodecs: [
				{
					kind: "audio",
					mimeType: "audio/opus",
					clockRate: 48000,
					channels: 2,
				},
				{
					kind: "video",
					mimeType: "video/VP8",
					clockRate: 90000,
					parameters: {
						"x-google-start-bitrate": 1000,
					},
				},
			] as RtpCodecCapability[],
		},
		webRtcTransport: {
			listenIps: [
				{ ip: "0.0.0.0", announcedIp: announcedIp ?? "127.0.0.0" },
			] as TransportListenInfo[],
			maxIncomingBitrate: 1500000,
			initialAvailableOutgoingBitrate: 1000000,
			enableUdp: true,
			enableTcp: true,
			preferUdp: true,
		},
	},
} as const;

// mediasoup configuration
// See https://mediasoup.org/documentation/v3/mediasoup/api/#WorkerSettings
// and https://mediasoup.org/documentation/v3/mediasoup/api/#RouterOptions
// See https://mediasoup.org/documentation/v3/mediasoup/api/#WebRtcTransportOptions for transport options

// --- Worker Settings ---
// Note: `rtcMinPort` and `rtcMaxPort` are crucial for firewall/NAT traversal.
// Ensure this range is open for UDP traffic on your server.
// const workerSettings = {
// 	logLevel: "warn", // 'debug', 'warn', 'error', 'none'
// 	logTags: [
// 		"info",
// 		"ice",
// 		"dtls",
// 		"rtp",
// 		"srtp",
// 		"rtcp",
// 		// 'rtx',
// 		// 'bwe',
// 		// 'score',
// 		// 'simulcast',
// 		// 'svc'
// 	],
// 	rtcMinPort: 40000, // Starting port for RTC traffic
// 	rtcMaxPort: 49999, // Ending port for RTC traffic
// 	// dtlsCertificateFile: process.env.MEDIASOUP_DTLS_CERT_FILE, // Optional: Path to DTLS certificate
// 	// dtlsPrivateKeyFile: process.env.MEDIASOUP_DTLS_PRIVATE_KEY_FILE, // Optional: Path to DTLS private key
// };

// --- Router Settings ---
// `mediaCodecs` define the codecs supported by the server router.
// Clients must support at least one of these codecs to communicate.
// Order matters: the first matching codec is preferred.
// const routerOptions = {
// 	mediaCodecs: [
// 		{
// 			kind: "audio",
// 			mimeType: "audio/opus",
// 			clockRate: 48000,
// 			channels: 2,
// 		},
// 		{
// 			kind: "video",
// 			mimeType: "video/VP8",
// 			clockRate: 90000,
// 			parameters: {
// 				"x-google-start-bitrate": 1000,
// 			},
// 		},
// 		{
// 			kind: "video",
// 			mimeType: "video/VP9",
// 			clockRate: 90000,
// 			parameters: {
// 				"profile-id": 2,
// 				"x-google-start-bitrate": 1000,
// 			},
// 		},
// 		{
// 			kind: "video",
// 			mimeType: "video/h264",
// 			clockRate: 90000,
// 			parameters: {
// 				"packetization-mode": 1,
// 				"profile-level-id": "4d0032", // Profile Constrained Baseline, Level 5.0
// 				"level-asymmetry-allowed": 1,
// 				"x-google-start-bitrate": 1000,
// 			},
// 		},
// 		// Add more codecs as needed (e.g., H265, AV1 if supported by clients and server setup)
// 	],
// } as const;

// --- WebRTC Transport Settings ---
// `listenIps` specify the IP addresses the transport will listen on.
// `announcedIp` is crucial for NAT traversal - it's the public IP address
// clients should use to connect to the server. Set this via an environment variable.
// const webRtcTransportOptions = {
// 	listenIps: [
// 		{
// 			ip: process.env.MEDIASOUP_LISTEN_IP || "0.0.0.0", // Listen on all interfaces by default
// 			announcedIp: process.env.MEDIASOUP_ANNOUNCED_IP || null, // IMPORTANT: Set this to your server's public IP
// 		},
// 	],
// 	enableUdp: true,
// 	enableTcp: true,
// 	preferUdp: true,
// 	// initialAvailableOutgoingBitrate: 1000000, // Start with 1 Mbps
// 	// minimumAvailableOutgoingBitrate: 600000, // Min 600 Kbps
// 	// maxSctpMessageSize: 262144, // For DataChannels if used
// 	// Additional options like enableSctp, numSctpStreams, etc.
// };

// --- Plain Transport Settings (Optional) ---
// Used for piping media to/from external processes like FFmpeg. Not used in this basic setup.
// const plainTransportOptions = {
//   listenIp: { ip: '0.0.0.0', announcedIp: process.env.MEDIASOUP_ANNOUNCED_IP },
//   rtcpMux: true,
//   comedia: true,
// };

// --- Number of Workers ---
// Typically set to the number of CPU cores available.
const numWorkers = Object.keys(os.cpus()).length;

// --- Peer/Room State Structure (Example) ---
// This defines the structure used in ws_utils.ts to store peer/room state.
// You might expand this based on your application's needs.
const peerStateStructure = {
	id: "", // socket.id
	roomId: "",
	transports: new Map(), // transport.id -> transport
	producers: new Map(), // producer.id -> producer
	consumers: new Map(), // consumer.id -> consumer
	dataProducers: new Map(), // dataProducer.id -> dataProducer (for chat)
	dataConsumers: new Map(), // dataConsumer.id -> dataConsumer (for chat)
};

const roomStateStructure = {
	id: "", // roomId
	router: null, // mediasoup Router instance
	peers: new Set(), // Set of socket.ids in the room
	audioLevelObserver: null, // Optional: for audio level indications
};

// Export the configurations
export {
	numWorkers,
	config,
	// plainTransportOptions, // Uncomment if using plain transports
	peerStateStructure, // Example state structure
	roomStateStructure, // Example state structure
};
