"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useToast } from "@/hooks/use-toast";
import { io, Socket } from "socket.io-client";
import * as mediasoupClient from "mediasoup-client";
import type { Device } from "mediasoup-client";
import type {
	RtpCapabilities,
	TransportOptions,
	Transport,
	Producer,
	Consumer,
	SctpStreamParameters,
	ProducerOptions,
	ConsumerOptions,
	DataProducerOptions,
	DataConsumerOptions,
	DataProducer,
	DataConsumer,
} from "mediasoup-client/types";

// Define message structure for chat
interface ChatMessage {
	id: string;
	sender: "local" | "remote"; // Can be peerId if needed
	text: string;
	timestamp: number;
}

// Structure to hold remote producer info
interface RemoteProducerInfo {
	peerId: string;
	producerId: string;
	kind: "audio" | "video";
	type?: string; // e.g., 'simple', 'simulcast', 'svc'
	appData?: Record<string, any>;
	// Potentially add producer.rtpParameters if needed for specific cases
}

// Structure to hold remote data producer info
interface RemoteDataProducerInfo {
	peerId: string;
	dataProducerId: string;
	label: string;
	protocol: string;
	sctpStreamParameters: SctpStreamParameters;
	appData?: Record<string, any>;
}

export function useWebRTC() {
	const { toast } = useToast();
	const [localStream, setLocalStream] = useState<MediaStream | null>(null);
	const [remoteStreams, setRemoteStreams] = useState<
		Record<string, MediaStream>
	>({}); // peerId -> combined MediaStream
	const [isCallActive, setIsCallActive] = useState(false); // Active if socket connected & potentially in room
	const [isScreenSharing, setIsScreenSharing] = useState(false);
	const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
	const [connectionStatus, setConnectionStatus] = useState<
		"disconnected" | "connecting" | "connected" | "failed"
	>("disconnected");
	const [socket, setSocket] = useState<Socket | null>(null);
	const [socketId, setSocketId] = useState<string | null>(null);
	const [roomId, setRoomId] = useState<string | null>(null); // Track the current room

	// Mediasoup specific refs
	const deviceRef = useRef<Device | null>(null);
	const sendTransportRef = useRef<Transport | null>(null);
	const recvTransportRef = useRef<Transport | null>(null);
	const producersRef = useRef<Map<string, Producer>>(new Map()); // kind ('video'/'audio'/'screen') -> Producer
	const consumersRef = useRef<Map<string, Consumer>>(new Map()); // consumer.id -> Consumer
	const dataProducerRef = useRef<DataProducer | null>(null); // Assuming one data producer for chat
	const dataConsumersRef = useRef<Map<string, DataConsumer>>(new Map()); // dataConsumer.id -> DataConsumer

	// Other refs
	const screenStreamRef = useRef<MediaStream | null>(null);
	const originalVideoTrackRef = useRef<MediaStreamTrack | null>(null);
	const handleHangUpRef = useRef<() => void>(() => {}); // Ref for cleanup function

	// Refs to store available remote producers/dataProducers
	const remoteProducersRef = useRef<Map<string, RemoteProducerInfo>>(new Map()); // producerId -> info
	const remoteDataProducersRef = useRef<Map<string, RemoteDataProducerInfo>>(
		new Map()
	); // dataProducerId -> info

	// --- Helper: Promisified Socket Emit ---
	const socketRequest = useCallback(
		(event: string, data = {}): Promise<any> => {
			return new Promise((resolve, reject) => {
				if (!socket) {
					return reject(new Error("Socket not connected"));
				}
				console.log(`[Socket Request] -> ${event}:`, data);
				socket.emit(event, data, (error: any, responseData: any) => {
					if (error) {
						console.error(`[Socket Response Error] <- ${event}:`, error);
						reject(error);
					} else {
						console.log(
							`[Socket Response OK] <- ${event}:`,
							responseData ?? "(no data)"
						);
						resolve(responseData);
					}
				});
			});
		},
		[socket]
	);

	// --- Socket.IO Connection & Mediasoup Device Loading ---
	useEffect(() => {
		const serverUrl =
			typeof window !== "undefined" ? window.location.origin : "";
		console.log("Connecting to Socket.IO server at:", serverUrl);

		const newSocket = io(serverUrl, {
			transports: ["websocket"],
			// path: "/mediasoup", // Uncomment if server uses this path
		});

		setSocket(newSocket);

		newSocket.on("connect", async () => {
			console.log("Socket connected:", newSocket.id);
			setSocketId(newSocket.id!);
			setIsCallActive(true);
			setConnectionStatus("connected"); // Initial socket connection
			toast({ title: "Connected", description: "Signaling server connected." });

			// 1. Create Mediasoup Device
			deviceRef.current = new mediasoupClient.Device();

			// 2. Get Router RTP Capabilities
			try {
				console.log("Requesting router RTP capabilities...");
				const routerRtpCapabilities = (await socketRequest(
					"getRouterRtpCapabilities"
				)) as RtpCapabilities;
				console.log("Router RTP capabilities received:", routerRtpCapabilities);

				// 3. Load Device
				if (!deviceRef.current.loaded) {
					console.log("Loading mediasoup device...");
					await deviceRef.current.load({ routerRtpCapabilities });
					console.log("Mediasoup device loaded successfully.");
				} else {
					console.log("Mediasoup device already loaded.");
				}
				// Now ready to join a room and create transports
			} catch (error) {
				console.error(
					"Failed to get router capabilities or load device:",
					error
				);
				if (error instanceof Error) {
					toast({
						title: "Initialization Error",
						description: `Failed to initialize mediasoup: ${
							error.message || error
						}`,
						variant: "destructive",
					});
				}
				setConnectionStatus("failed");
				newSocket.disconnect(); // Disconnect if init fails
			}
		});

		newSocket.on("connect_error", (error) => {
			console.error("Socket connection error:", error);
			toast({
				title: "Connection Error",
				description: `Signaling server connection failed: ${error.message}`,
				variant: "destructive",
			});
			setIsCallActive(false);
			setConnectionStatus("failed");
		});

		newSocket.on("disconnect", (reason) => {
			console.log("Socket disconnected:", reason);
			toast({
				title: "Disconnected",
				description: `Signaling server disconnected: ${reason}`,
				variant: "destructive",
			});
			handleHangUpRef.current(); // Clean up everything on disconnect
			setSocketId(null);
			setIsCallActive(false);
			setRoomId(null);
			setConnectionStatus("disconnected");
			deviceRef.current = null; // Reset device
		});

		// --- Mediasoup Signaling Event Listeners (from Server) ---
		newSocket.on("new-producer", async (data: RemoteProducerInfo) => {
			const { peerId, producerId, kind, appData } = data;
			console.log(
				`[Event] New producer detected: peer=${peerId}, producer=${producerId}, kind=${kind}`
			);
			remoteProducersRef.current.set(producerId, data);
			await consumeProducer(producerId); // Automatically consume new producers
		});

		newSocket.on("producer-closed", ({ producerId }) => {
			console.log(`[Event] Producer closed: producer=${producerId}`);
			remoteProducersRef.current.delete(producerId);
			const consumer = consumersRef.current.get(producerId); // Assuming consumerId might be linked to producerId, adjust if needed
			if (consumer) {
				consumer.close();
				consumersRef.current.delete(consumer.id); // Use actual consumer ID if different
				// Update remote streams state
				updateRemoteStreams();
			}
		});

		newSocket.on("newDataProducer", async (data: RemoteDataProducerInfo) => {
			const { peerId, dataProducerId, label } = data;
			console.log(
				`[Event] New data producer detected: peer=${peerId}, dataProducer=${dataProducerId}, label=${label}`
			);
			remoteDataProducersRef.current.set(dataProducerId, data);
			await consumeDataProducer(dataProducerId);
		});

		newSocket.on("dataProducer-closed", ({ dataProducerId }) => {
			console.log(
				`[Event] Data producer closed: dataProducer=${dataProducerId}`
			);
			remoteDataProducersRef.current.delete(dataProducerId);
			const dataConsumer = dataConsumersRef.current.get(dataProducerId); // Adjust if ID mapping differs
			if (dataConsumer) {
				dataConsumer.close();
				dataConsumersRef.current.delete(dataConsumer.id);
			}
		});

		newSocket.on("consumer-closed", ({ consumerId }) => {
			console.log(`[Event] Consumer closed by server: consumer=${consumerId}`);
			const consumer = findConsumerById(consumerId);
			if (consumer) {
				consumer.close();
				consumersRef.current.delete(consumerId);
				updateRemoteStreams();
			}
		});

		newSocket.on("dataConsumer-closed", ({ dataConsumerId }) => {
			console.log(
				`[Event] Data consumer closed by server: dataConsumer=${dataConsumerId}`
			);
			const dataConsumer = dataConsumersRef.current.get(dataConsumerId);
			if (dataConsumer) {
				dataConsumer.close();
				dataConsumersRef.current.delete(dataConsumerId);
			}
		});

		newSocket.on("peer-joined", ({ peerId }) => {
			console.log(`[Event] Peer joined: ${peerId}`);
			toast({
				title: "Peer Joined",
				description: `User ${peerId.substring(0, 6)}... joined.`,
			});
			// Existing producers from this peer will be announced via 'new-producer'
		});

		newSocket.on("peer-left", ({ peerId }) => {
			console.log(`[Event] Peer left: ${peerId}`);
			toast({
				title: "Peer Left",
				description: `User ${peerId.substring(0, 6)}... left.`,
			});
			// Clean up consumers associated with this peer
			consumersRef.current.forEach((consumer) => {
				if (consumer.appData.producerPeerId === peerId) {
					console.log(
						`Closing consumer ${consumer.id} for left peer ${peerId}`
					);
					consumer.close();
					consumersRef.current.delete(consumer.id);
				}
			});
			dataConsumersRef.current.forEach((dataConsumer) => {
				if (dataConsumer.appData.dataProducerPeerId === peerId) {
					console.log(
						`Closing dataConsumer ${dataConsumer.id} for left peer ${peerId}`
					);
					dataConsumer.close();
					dataConsumersRef.current.delete(dataConsumer.id);
				}
			});
			// Remove the peer's producers from our remote list
			remoteProducersRef.current.forEach((info, id) => {
				if (info.peerId === peerId) remoteProducersRef.current.delete(id);
			});
			remoteDataProducersRef.current.forEach((info, id) => {
				if (info.peerId === peerId) remoteDataProducersRef.current.delete(id);
			});
			// Update UI streams
			updateRemoteStreams();
		});

		return () => {
			console.log("Cleaning up socket connection");
			handleHangUpRef.current(); // Ensure full cleanup
			newSocket.disconnect();
			setSocket(null);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []); // Initial setup effect

	// --- Room Joining Logic ---
	const joinRoom = useCallback(
		async (newRoomId: string) => {
			if (!socket || !deviceRef.current || !deviceRef.current.loaded) {
				toast({
					title: "Error",
					description: "Cannot join room: Not connected or device not loaded.",
					variant: "destructive",
				});
				return;
			}
			if (roomId === newRoomId) {
				toast({ title: "Info", description: "Already in this room." });
				return;
			}

			console.log(`Attempting to join room: ${newRoomId}`);
			setConnectionStatus("connecting");

			try {
				// Leave previous room if applicable (handled by server 'join-room' logic too, but good practice)
				if (roomId) {
					console.log("Leaving previous room client-side:", roomId);
					await handleHangUpRef.current(); // Full cleanup before joining new room
					// Re-initialize device if necessary after cleanup (shouldn't be needed if cleanup is correct)
				}

				// Server join logic & get existing peers
				const { peerIds: existingPeerIds } = await socketRequest(
					"join-room",
					newRoomId
				);
				setRoomId(newRoomId);
				console.log(
					"Successfully joined room:",
					newRoomId,
					"Existing peers:",
					existingPeerIds
				);

				// Create Send and Recv transports
				await Promise.all([createSendTransport(), createRecvTransport()]);

				setConnectionStatus("connected"); // Connected to room and transports ready
				toast({
					title: "Room Joined",
					description: `Entered room: ${newRoomId}`,
				});

				// Optionally, start media automatically after joining
				if (!localStream) {
					await initializeMedia(); // Get media and start producing
				}

				// Existing peers' producers will be signaled via 'new-producer' events
			} catch (error) {
				console.error(`Failed to join room ${newRoomId}:`, error);
				if (error instanceof Error) {
					toast({
						title: "Join Error",
						description: `Could not join room: ${error.message || error}`,
						variant: "destructive",
					});
				}
				setConnectionStatus("failed");
				await handleHangUpRef.current(); // Clean up on failure
			}
		},
		[socket, roomId, localStream, socketRequest, toast]
	); // Removed initializeMedia dependency

	// --- Mediasoup Transport Creation ---
	const createSendTransport = useCallback(async () => {
		if (!socket || !deviceRef.current) return;
		console.log("Creating send transport...");
		try {
			const transportInfo = (await socketRequest("createWebRtcTransport", {
				producing: true,
				consuming: false,
			})) as TransportOptions;
			console.log("Send transport info received:", transportInfo);

			const transport = deviceRef.current.createSendTransport(transportInfo);
			sendTransportRef.current = transport;

			transport.on("connect", async ({ dtlsParameters }, callback, errback) => {
				console.log("Send transport 'connect' event");
				try {
					await socketRequest("connectWebRtcTransport", {
						transportId: transport.id,
						dtlsParameters,
					});
					console.log("Send transport connected successfully");
					callback(); // Inform mediasoup-client transport is connected
				} catch (error) {
					console.error("Error connecting send transport:", error);
					errback(error as Error); // Inform mediasoup-client connection failed
				}
			});

			transport.on(
				"produce",
				async ({ kind, rtpParameters, appData }, callback, errback) => {
					console.log(`Send transport 'produce' event (kind: ${kind})`);
					try {
						const { id: producerId } = await socketRequest("produce", {
							transportId: transport.id,
							kind,
							rtpParameters,
							appData,
						});
						console.log(
							`Producer created on server: ${producerId} (kind: ${kind})`
						);
						callback({ id: producerId }); // Inform mediasoup-client of the server-side producer ID
					} catch (error) {
						console.error(`Error producing ${kind} on server:`, error);
						errback(error as Error); // Inform mediasoup-client production failed
					}
				}
			);

			transport.on(
				"producedata",
				async (
					{ sctpStreamParameters, label, protocol, appData },
					callback,
					errback
				) => {
					console.log(`Send transport 'producedata' event (label: ${label})`);
					try {
						const { id: dataProducerId } = await socketRequest("produceData", {
							transportId: transport.id,
							sctpStreamParameters,
							label,
							protocol,
							appData,
						});
						console.log(
							`DataProducer created on server: ${dataProducerId} (label: ${label})`
						);
						callback({ id: dataProducerId });
					} catch (error) {
						console.error(
							`Error producing data (label: ${label}) on server:`,
							error
						);
						errback(error as Error);
					}
				}
			);

			transport.on("connectionstatechange", (state) => {
				console.log(`Send transport state changed: ${state}`);
				// Handle states like 'failed', 'disconnected', 'closed'
				if (state === "failed" || state === "closed") {
					toast({
						title: "Send Connection Failed",
						description: "Connection for sending media failed.",
						variant: "destructive",
					});
					// Optionally try to recreate transport or handle cleanup
					transport.close();
					sendTransportRef.current = null;
				}
			});

			console.log("Send transport created locally.");
		} catch (error) {
			console.error("Error creating send transport:", error);
			toast({
				title: "Transport Error",
				description: "Failed to create sending transport.",
				variant: "destructive",
			});
		}
	}, [socket, socketRequest, toast]);

	const createRecvTransport = useCallback(async () => {
		if (!socket || !deviceRef.current) return;
		console.log("Creating receive transport...");
		try {
			const transportInfo = (await socketRequest("createWebRtcTransport", {
				producing: false,
				consuming: true,
			})) as TransportOptions;
			console.log("Receive transport info received:", transportInfo);

			const transport = deviceRef.current.createRecvTransport(transportInfo);
			recvTransportRef.current = transport;

			transport.on("connect", async ({ dtlsParameters }, callback, errback) => {
				console.log("Receive transport 'connect' event");
				try {
					await socketRequest("connectWebRtcTransport", {
						transportId: transport.id,
						dtlsParameters,
					});
					console.log("Receive transport connected successfully");
					callback();
				} catch (error) {
					console.error("Error connecting receive transport:", error);
					errback(error as Error);
				}
			});

			transport.on("connectionstatechange", (state) => {
				console.log(`Receive transport state changed: ${state}`);
				if (state === "failed" || state === "closed") {
					toast({
						title: "Receive Connection Failed",
						description: "Connection for receiving media failed.",
						variant: "destructive",
					});
					transport.close();
					recvTransportRef.current = null;
				}
			});
			console.log("Receive transport created locally.");
		} catch (error) {
			console.error("Error creating receive transport:", error);
			toast({
				title: "Transport Error",
				description: "Failed to create receiving transport.",
				variant: "destructive",
			});
		}
	}, [socket, socketRequest, toast]);

	// --- Media Handling & Production ---
	const produceTrack =
		// useCallback(
		async (track: MediaStreamTrack, kind: "audio" | "video" | "screen") => {
			if (!sendTransportRef.current || !track) {
				console.warn(`Cannot produce ${kind}, transport or track not ready.`);
				return;
			}
			const existingProducer = producersRef.current.get(kind);
			if (existingProducer && existingProducer.track?.id === track.id) {
				console.log(`Track ${track.id} (${kind}) already being produced.`);
				return; // Avoid producing the same track again
			}
			// Close existing producer for this kind before creating a new one (e.g., switching camera)
			if (existingProducer) {
				console.log(
					`Closing existing ${kind} producer: ${existingProducer.id}`
				);
				existingProducer.close();
				// Server will be notified via transport 'producerclose' or similar, no need for specific emit?
				// Or explicitly notify server? Check mediasoup best practices.
				producersRef.current.delete(kind);
			}

			console.log(`Attempting to produce ${kind} track: ${track.id}`);
			let producerOptions: ProducerOptions = { track, appData: { kind } };

			// Add simulcast for video/screen if supported and desired
			if (
				(kind === "video" || kind === "screen") &&
				deviceRef.current?.canProduce("video")
			) {
				// Example simulcast encodings (adjust qualities as needed)
				producerOptions.encodings = [
					{ rid: "q", maxBitrate: 100000, scaleResolutionDownBy: 4 }, // Low quality
					{ rid: "h", maxBitrate: 300000, scaleResolutionDownBy: 2 }, // Medium quality
					{ rid: "f", maxBitrate: 1000000 }, // High quality (full res)
				];
				producerOptions.codecOptions = {
					videoGoogleStartBitrate: 1000,
				};
				console.log("Using simulcast encodings for", kind);
			}

			try {
				const producer = await sendTransportRef.current.produce(
					producerOptions
				);
				producersRef.current.set(kind, producer); // Store producer by kind
				console.log(
					`Successfully produced ${kind} track, producer ID: ${producer.id}`
				);

				producer.on("trackended", () => {
					console.warn(`${kind} track ended (on trackended event)`);
					// Handle track ending: Close producer, potentially try to restart media?
					toast({
						title: `${kind.charAt(0).toUpperCase() + kind.slice(1)} Stopped`,
						description: `Your ${kind} track ended unexpectedly.`,
					});
					producer.close();
					producersRef.current.delete(kind);
					if (kind === "screen") {
						// If screen share track ends, trigger toggle to switch back
						setIsScreenSharing((currentIsScreenSharing) => {
							if (currentIsScreenSharing) {
								console.log(
									"Screen track ended, initiating switch back to camera..."
								);
								Promise.resolve().then(toggleScreenSharing); // Schedule async
							}
							return false; // Update state immediately or let toggle handle? Let toggle handle.
						});
					} else if (kind === "video") {
						originalVideoTrackRef.current = null;
						// Maybe try getMedia again?
					} else {
						// Handle audio track ending if needed
					}
				});

				producer.on("transportclose", () => {
					console.log(`${kind} producer's transport closed`);
					producersRef.current.delete(kind);
				});
			} catch (error) {
				console.error(`Error producing ${kind} track:`, error);
				toast({
					title: "Production Error",
					description: `Failed to send ${kind} stream.`,
					variant: "destructive",
				});
				track.stop(); // Stop the track if production failed
			}
		};
	// [toast, toggleScreenSharing]); // Added toggleScreenSharing

	// --- Screen Sharing ---
	const toggleScreenSharing =
		// useCallback(
		async () => {
			console.log("Toggling screen sharing. Current state:", isScreenSharing);
			if (!sendTransportRef.current) {
				toast({
					title: "Error",
					description: "Cannot share screen: Connection not ready.",
					variant: "destructive",
				});
				return;
			}

			const videoProducer = producersRef.current.get("video");
			const screenProducer = producersRef.current.get("screen");

			if (isScreenSharing) {
				// Stop screen sharing, switch back to camera
				console.log("Stopping screen sharing...");
				if (screenProducer) {
					screenProducer.close();
					producersRef.current.delete("screen");
				}
				if (screenStreamRef.current) {
					screenStreamRef.current.getTracks().forEach((track) => track.stop());
					screenStreamRef.current = null;
				}

				// Ensure original video track exists and is live
				let cameraTrack: MediaStreamTrack | null = null;
				if (
					originalVideoTrackRef.current &&
					originalVideoTrackRef.current.readyState === "live"
				) {
					cameraTrack = originalVideoTrackRef.current;
					console.log(
						"Switching back to original camera track:",
						cameraTrack.id
					);
				} else {
					console.warn(
						"Original camera track not available or ended. Trying to get a new one."
					);
					try {
						const newStream = await navigator.mediaDevices.getUserMedia({
							video: true,
						});
						cameraTrack = newStream.getVideoTracks()[0];
						if (cameraTrack) {
							originalVideoTrackRef.current = cameraTrack; // Update ref
							// Need to update the localStream state with this new track if audio is also present
							const audioTrack = localStream?.getAudioTracks()[0];
							setLocalStream(
								audioTrack
									? new MediaStream([cameraTrack, audioTrack])
									: new MediaStream([cameraTrack])
							);
						} else {
							console.error("Failed to get new camera track.");
						}
					} catch (error) {
						console.error("Error getting new camera track:", error);
						toast({
							title: "Camera Error",
							description: "Could not restart camera.",
							variant: "destructive",
						});
					}
				}

				if (cameraTrack && !producersRef.current.has("video")) {
					console.log("Producing camera track after stopping screen share.");
					await produceTrack(cameraTrack, "video");
				} else if (cameraTrack && producersRef.current.has("video")) {
					console.log("Replacing existing video producer track with camera.");
					await producersRef.current
						.get("video")
						?.replaceTrack({ track: cameraTrack });
				} else if (!cameraTrack && producersRef.current.has("video")) {
					console.log(
						"Stopping video producer as no camera track is available."
					);
					producersRef.current.get("video")?.close();
					producersRef.current.delete("video");
					setLocalStream((prev) =>
						prev ? new MediaStream(prev.getAudioTracks()) : null
					); // Update local preview
				}

				setIsScreenSharing(false);
				toast({ title: "Screen Sharing Stopped" });
			} else {
				// Start screen sharing
				console.log("Starting screen sharing...");
				if (!originalVideoTrackRef.current && videoProducer?.track) {
					// Store the current video track if we haven't already
					originalVideoTrackRef.current = videoProducer.track;
					console.log(
						"Storing current camera track:",
						originalVideoTrackRef.current.id
					);
				}

				try {
					const stream = await navigator.mediaDevices.getDisplayMedia({
						video: true,
					});
					const track = stream.getVideoTracks()[0];
					if (!track) throw new Error("No screen track found");
					screenStreamRef.current = stream; // Store stream ref

					// Stop existing video producer if any
					if (videoProducer) {
						console.log(
							"Closing existing video producer before starting screen share."
						);
						videoProducer.close();
						producersRef.current.delete("video");
					}

					await produceTrack(track, "screen");
					setIsScreenSharing(true);
					toast({ title: "Screen Sharing Started" });

					track.onended = () => {
						console.log("Screen sharing track ended (onended event detected).");
						// Check state *inside* onended to avoid race conditions
						setIsScreenSharing((currentIsScreenSharing) => {
							if (currentIsScreenSharing) {
								console.log(
									"Detected screen share ended via onended, attempting to switch back to camera..."
								);
								// Use the async toggle function directly
								toggleScreenSharing().catch((e: Error) =>
									console.error(
										"Error toggling back after screen share ended:",
										e
									)
								);
							} else {
								console.log(
									"Screen track ended, but state indicates sharing is already stopped."
								);
							}
							return false; // Assume toggle handles the final state
						});
					};
				} catch (error) {
					console.error("Error starting screen sharing:", error);
					if (error instanceof Error) {
						toast({
							title: "Screen Share Error",
							description: `Could not start screen sharing: ${error.message}`,
							variant: "destructive",
						});
					}
					if (screenStreamRef.current) {
						screenStreamRef.current.getTracks().forEach((t) => t.stop());
						screenStreamRef.current = null;
					}
					// If screen share failed, ensure video producer is potentially restarted
					if (
						!producersRef.current.has("video") &&
						originalVideoTrackRef.current?.readyState === "live"
					) {
						console.log(
							"Restarting video producer after failed screen share attempt."
						);
						await produceTrack(originalVideoTrackRef.current, "video");
					}
				}
			}
		};
	// [isScreenSharing, toast, produceTrack, localStream]); // Removed dependency loop

	const initializeMedia =
		// useCallback(
		async (
			constraints: MediaStreamConstraints = { video: true, audio: true }
		) => {
			if (!sendTransportRef.current) {
				toast({
					title: "Error",
					description: "Cannot get media: Send transport not ready.",
					variant: "destructive",
				});
				return false;
			}
			if (localStream) {
				console.warn("Media stream already exists. Re-initializing.");
				// Stop existing tracks before getting new ones
				localStream.getTracks().forEach((track) => track.stop());
				producersRef.current.forEach((p) => p.close());
				producersRef.current.clear();
				setLocalStream(null);
			}

			console.log("Initializing media devices...");
			try {
				const stream = await navigator.mediaDevices.getUserMedia(constraints);
				setLocalStream(stream);
				console.log("Media stream acquired:", stream);

				const audioTrack = stream.getAudioTracks()[0];
				const videoTrack = stream.getVideoTracks()[0];
				originalVideoTrackRef.current = videoTrack || null; // Store original

				// Produce audio and video tracks
				if (audioTrack) await produceTrack(audioTrack, "audio");
				if (videoTrack) await produceTrack(videoTrack, "video");

				// Start DataProducer for chat after media is ready
				await produceDataChannel();

				return true;
			} catch (error) {
				console.error("Error accessing media devices.", error);
				toast({
					title: "Media Error",
					description: "Could not access camera/microphone. Check permissions.",
					variant: "destructive",
				});
				setLocalStream(null); // Ensure local stream is null on error
				return false;
			}
		};
	// [localStream, produceTrack, toast, produceDataChannel]
	// ); // Added produceDataChannel

	const stopMedia = useCallback(() => {
		console.log("Stopping local media and producers...");
		if (localStream) {
			localStream.getTracks().forEach((track) => track.stop());
			setLocalStream(null);
		}
		if (screenStreamRef.current) {
			screenStreamRef.current.getTracks().forEach((track) => track.stop());
			screenStreamRef.current = null;
		}
		producersRef.current.forEach((producer) => producer.close());
		producersRef.current.clear();
		dataProducerRef.current?.close();
		dataProducerRef.current = null;
		setIsScreenSharing(false);
		originalVideoTrackRef.current = null;
	}, [localStream]);

	// --- Consumer Handling ---
	const findConsumerById = (consumerId: string): Consumer | undefined => {
		let foundConsumer: Consumer | undefined;
		consumersRef.current.forEach((c) => {
			if (c.id === consumerId) foundConsumer = c;
		});
		return foundConsumer;
	};

	const consumeProducer =
		// useCallback(
		async (producerId: string) => {
			if (
				!recvTransportRef.current ||
				!deviceRef.current ||
				!deviceRef.current.loaded
			) {
				console.warn(
					`Cannot consume producer ${producerId}: transport or device not ready.`
				);
				return;
			}
			const producerInfo = remoteProducersRef.current.get(producerId);
			if (!producerInfo) {
				console.warn(`Producer info for ${producerId} not found.`);
				return;
			}

			console.log(
				`Attempting to consume producer: ${producerId} (kind: ${producerInfo.kind})`
			);
			try {
				const { rtpCapabilities } = deviceRef.current;
				const data = (await socketRequest("consume", {
					consumerTransportId: recvTransportRef.current.id,
					producerId,
					rtpCapabilities, // Send client capabilities
				})) as ConsumerOptions & { id: string }; // Server returns consumer params + ID

				if (!data) {
					throw new Error("Server did not return consumer parameters.");
				}

				const consumer = await recvTransportRef.current.consume(data);
				consumersRef.current.set(consumer.id, consumer); // Store by consumer ID
				console.log(
					`Consumer created: ${consumer.id} (track: ${consumer.track.id}, kind: ${consumer.kind})`
				);

				consumer.on("transportclose", () => {
					console.log(`Consumer ${consumer.id} transport closed`);
					consumersRef.current.delete(consumer.id);
					updateRemoteStreams();
				});
				consumer.on("@close", () => {
					console.log(`Consumer ${consumer.id} producer closed`);
					consumersRef.current.delete(consumer.id);
					updateRemoteStreams();
					toast({
						title: "Stream Ended",
						description: `Incoming ${consumer.kind} stream stopped.`,
					});
				});
				// consumer.on('producerpause', () => { console.log(`Consumer ${consumer.id} producer paused`); /* Update UI? */ });
				// consumer.on('producerresume', () => { console.log(`Consumer ${consumer.id} producer resumed`); /* Update UI? */ });

				// If it's a video consumer, potentially start paused and request key frame
				// Server might handle initial pause state in `consume` response.
				// if (consumer.kind === 'video' && consumer.paused) {
				//     console.log(`Consumer ${consumer.id} starting paused, requesting resume...`);
				//     await resumeConsumer(consumer.id); // Ask server to resume
				// }

				// Update the remote streams state
				updateRemoteStreams();
			} catch (error) {
				console.error(`Error consuming producer ${producerId}:`, error);
				if (error instanceof Error) {
					toast({
						title: "Consume Error",
						description: `Could not receive stream: ${error.message || error}`,
						variant: "destructive",
					});
				}
			}
		};
	// [socketRequest, toast, updateRemoteStreams]
	// ); // Added updateRemoteStreams

	const resumeConsumer = useCallback(
		async (consumerId: string) => {
			const consumer = findConsumerById(consumerId);
			if (!consumer) {
				console.warn(`Cannot resume: Consumer ${consumerId} not found.`);
				return;
			}
			if (!consumer.paused) {
				console.log(`Consumer ${consumerId} is not paused.`);
				return;
			}
			console.log(`Requesting server to resume consumer: ${consumerId}`);
			try {
				await socketRequest("resumeConsumer", { consumerId });
				// Server side resumes, client side might automatically reflect this?
				// Mediasoup-client might handle this internally, or we might need to call consumer.resume() here
				// Test this behavior. For now, assume server resume is enough.
				console.log(`Server confirmed resume for consumer: ${consumerId}`);
				// Optionally force UI update if needed:
				// updateRemoteStreams();
			} catch (error) {
				console.error(`Error resuming consumer ${consumerId}:`, error);
				if (error instanceof Error) {
					toast({
						title: "Resume Error",
						description: `Failed to resume stream: ${error.message || error}`,
						variant: "destructive",
					});
				}
			}
		},
		[socketRequest, toast]
	);

	// --- Remote Stream Management ---
	const updateRemoteStreams = useCallback(() => {
		console.log("Updating remote streams state...");
		const newRemoteStreams: Record<string, MediaStream> = {};
		const peersWithStreams: Record<string, MediaStreamTrack[]> = {}; // peerId -> [tracks]

		consumersRef.current.forEach((consumer) => {
			const peerId = consumer.appData.producerPeerId as string; // Get peerId from appData
			if (!peerId) return;

			if (!peersWithStreams[peerId]) {
				peersWithStreams[peerId] = [];
			}
			if (
				consumer.track &&
				consumer.track.readyState === "live" &&
				!consumer.paused
			) {
				peersWithStreams[peerId].push(consumer.track);
			} else {
				console.log(
					`Skipping track for peer ${peerId}, consumer ${consumer.id}: Track null, ended, or paused.`
				);
			}
		});

		// Create MediaStream objects for each peer
		for (const peerId in peersWithStreams) {
			if (peersWithStreams[peerId].length > 0) {
				// Sort tracks? (e.g., audio first) - Optional
				// peersWithStreams[peerId].sort((a, b) => a.kind.localeCompare(b.kind));
				newRemoteStreams[peerId] = new MediaStream(peersWithStreams[peerId]);
				console.log(
					`Created stream for peer ${peerId} with tracks:`,
					peersWithStreams[peerId].map((t) => `${t.kind}:${t.id}`)
				);
			} else {
				console.log(`No active tracks found for peer ${peerId}`);
			}
		}

		// console.log("New remote streams:", newRemoteStreams);
		setRemoteStreams(newRemoteStreams); // Update state
	}, []); // No external dependencies, relies on consumersRef

	// --- Data Channel (Chat) ---
	const produceDataChannel = useCallback(async () => {
		if (!sendTransportRef.current || dataProducerRef.current) {
			console.warn(
				"Cannot produce data channel: Transport not ready or producer already exists."
			);
			return;
		}
		console.log("Attempting to produce data channel for chat...");
		try {
			const dataProducerOptions: DataProducerOptions = {
				ordered: true, // Ensure messages arrive in order
				label: "chat",
				protocol: "text/plain", // Example protocol
				appData: { type: "chat" },
			};
			const dataProducer = await sendTransportRef.current.produceData(
				dataProducerOptions
			);
			dataProducerRef.current = dataProducer;
			console.log(
				`Data producer created: ${dataProducer.id} (label: ${dataProducer.label})`
			);

			dataProducer.on("transportclose", () => {
				console.log("Data producer transport closed");
				dataProducerRef.current = null;
			});
			dataProducer.on("open", () => {
				console.log("Data producer channel opened.");
				// toast({ title: "Chat Ready", description: "You can now send messages." });
			});
			dataProducer.on("close", () => {
				console.log("Data producer channel closed.");
				dataProducerRef.current = null; // Clear ref on close
				toast({
					title: "Chat Disconnected",
					description: "Chat channel closed.",
					variant: "destructive",
				});
			});
			dataProducer.on("error", (error) => {
				console.error("Data producer error:", error);
				toast({
					title: "Chat Error",
					description: `Chat channel error: ${error.message}`,
					variant: "destructive",
				});
				dataProducer.close();
				dataProducerRef.current = null;
			});
		} catch (error) {
			console.error("Error producing data channel:", error);
			toast({
				title: "Chat Error",
				description: "Failed to create chat channel.",
				variant: "destructive",
			});
		}
	}, [toast]);

	const consumeDataProducer = useCallback(
		async (dataProducerId: string) => {
			if (
				!recvTransportRef.current ||
				!deviceRef.current ||
				!deviceRef.current.loaded
			) {
				console.warn(
					`Cannot consume data producer ${dataProducerId}: transport or device not ready.`
				);
				return;
			}
			const producerInfo = remoteDataProducersRef.current.get(dataProducerId);
			if (!producerInfo) {
				console.warn(`DataProducer info for ${dataProducerId} not found.`);
				return;
			}

			console.log(
				`Attempting to consume dataProducer: ${dataProducerId} (label: ${producerInfo.label})`
			);
			try {
				const data = (await socketRequest("consumeData", {
					consumerTransportId: recvTransportRef.current.id,
					dataProducerId,
				})) as DataConsumerOptions & { id: string };

				if (!data) {
					throw new Error("Server did not return data consumer parameters.");
				}

				const dataConsumer = await recvTransportRef.current.consumeData(data);
				dataConsumersRef.current.set(dataConsumer.id, dataConsumer);
				console.log(
					`Data consumer created: ${dataConsumer.id} (label: ${dataConsumer.label})`
				);

				dataConsumer.on("transportclose", () => {
					/* ... close dataConsumer ... */ dataConsumersRef.current.delete(
						dataConsumer.id
					);
				});
				dataConsumer.on("close", () => {
					console.log(`DataConsumer ${dataConsumer.id} dataProducer closed`);
					dataConsumer.close();
					dataConsumersRef.current.delete(dataConsumer.id);
					toast({
						title: "Chat Disconnected",
						description: `Chat with ${producerInfo.peerId.substring(
							0,
							6
						)}... ended.`,
					});
				});
				dataConsumer.on("message", (message) => {
					console.log(
						`DataConsumer ${dataConsumer.id} message received (label: ${dataConsumer.label})`
					);
					if (dataConsumer.label === "chat" && typeof message === "string") {
						try {
							// Assuming text messages for chat
							const newMessage: ChatMessage = {
								id: `remote-${
									dataConsumer.appData.dataProducerPeerId
								}-${Date.now()}`,
								sender: "remote", // Could use dataConsumer.appData.dataProducerPeerId
								text: message,
								timestamp: Date.now(),
							};
							setChatMessages((prev) => [...prev, newMessage]);
						} catch (e) {
							console.error(
								"Error processing chat message:",
								e,
								"Raw data:",
								message
							);
						}
					} else {
						console.warn("Received non-string or non-chat message:", message);
					}
				});
				dataConsumer.on("close", () => {
					console.log(`DataConsumer ${dataConsumer.id} closed.`);
					dataConsumersRef.current.delete(dataConsumer.id);
				});
				dataConsumer.on("error", (error) => {
					console.error(`DataConsumer ${dataConsumer.id} error:`, error);
					toast({
						title: "Chat Error",
						description: "Error receiving chat messages.",
						variant: "destructive",
					});
				});
			} catch (error) {
				console.error(
					`Error consuming data producer ${dataProducerId}:`,
					error
				);
				if (error instanceof Error) {
					toast({
						title: "Chat Error",
						description: `Could not receive chat: ${error.message || error}`,
						variant: "destructive",
					});
				}
			}
		},
		[socketRequest, toast]
	);

	const sendMessage = useCallback(
		(text: string) => {
			if (
				!dataProducerRef.current ||
				dataProducerRef.current.readyState !== "open"
			) {
				toast({
					title: "Chat Error",
					description: "Chat channel not open.",
					variant: "destructive",
				});
				return;
			}
			if (!text.trim()) {
				toast({
					title: "Empty Message",
					description: "Cannot send empty message.",
				});
				return;
			}

			try {
				dataProducerRef.current.send(text);
				console.log(`Message sent via data channel: "${text}"`);
				// Add local message to state
				const newMessage: ChatMessage = {
					id: `local-${socketId}-${Date.now()}`,
					sender: "local",
					text: text,
					timestamp: Date.now(),
				};
				setChatMessages((prev) => [...prev, newMessage]);
			} catch (error) {
				console.error("Failed to send chat message:", error);
				toast({
					title: "Chat Send Error",
					description: "Could not send message.",
					variant: "destructive",
				});
			}
		},
		[socketId, toast]
	);

	// --- Call Control ---
	const handleHangUp = useCallback(async () => {
		console.log("Hanging up / Cleaning up...");
		stopMedia(); // Stop local tracks & producers

		// Close transports
		sendTransportRef.current?.close();
		recvTransportRef.current?.close();
		sendTransportRef.current = null;
		recvTransportRef.current = null;

		// Close consumers
		consumersRef.current.forEach((c) => c.close());
		consumersRef.current.clear();
		dataConsumersRef.current.forEach((dc) => dc.close());
		dataConsumersRef.current.clear();

		// Clear remote state
		setRemoteStreams({});
		remoteProducersRef.current.clear();
		remoteDataProducersRef.current.clear();

		// Reset local state
		setChatMessages([]);
		setIsCallActive(socket?.connected ?? false); // Reflect socket state
		setConnectionStatus(socket?.connected ? "connected" : "disconnected"); // Reflect socket state

		// Explicitly leave the room on the server
		if (socket && roomId) {
			try {
				console.log("Emitting leave-room to server...");
				// Use await with socketRequest for confirmation
				await socketRequest("leave-room");
				console.log("Server acknowledged leave-room.");
			} catch (error) {
				console.error("Error leaving room on server:", error);
			} finally {
				setRoomId(null); // Clear room ID after attempting to leave
			}
		} else {
			setRoomId(null); // Clear room ID if no socket/room
		}

		toast({ title: "Call Ended", description: "Disconnected from room." });
	}, [stopMedia, toast, socket, roomId, socketRequest]); // Added socket, roomId, socketRequest

	// Update the ref whenever handleHangUp changes
	useEffect(() => {
		handleHangUpRef.current = handleHangUp;
	}, [handleHangUp]);

	// --- Mute/Video Toggle (Simplified Example) ---
	const toggleMute = useCallback(() => {
		const producer = producersRef.current.get("audio");
		if (!producer) return;
		if (producer.paused) {
			producer.resume();
			toast({ title: "Microphone Unmuted" });
		} else {
			producer.pause();
			toast({ title: "Microphone Muted" });
		}
		// Note: Need to update local state for UI feedback if not derived from producer.paused
	}, [toast]);

	const toggleVideo = useCallback(() => {
		if (isScreenSharing) {
			toast({
				title: "Action Disabled",
				description: "Cannot toggle camera while screen sharing.",
			});
			return;
		}
		const producer = producersRef.current.get("video");
		if (!producer) return;
		if (producer.paused) {
			producer.resume();
			toast({ title: "Camera Enabled" });
		} else {
			producer.pause();
			toast({ title: "Camera Disabled" });
		}
		// Note: Need to update local state for UI feedback
	}, [isScreenSharing, toast]);

	// --- Return State and Actions ---
	return {
		socket,
		socketId,
		roomId,
		localStream,
		remoteStreams, // Now an object: { peerId: MediaStream }
		isCallActive,
		isScreenSharing,
		chatMessages,
		connectionStatus,
		getMedia: initializeMedia, // Use initializeMedia which includes production
		stopMedia: handleHangUp, // Hangup handles stopping media now
		joinRoom,
		handleHangUp,
		toggleScreenSharing,
		sendMessage,
		// Expose mute/video toggles if needed for UI binding
		toggleMute,
		toggleVideo,
		// Expose consumer resume if manual control is desired
		resumeConsumer,
	};
}
