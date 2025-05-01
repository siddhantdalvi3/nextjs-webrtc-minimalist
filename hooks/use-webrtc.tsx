"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { MutableRefObject } from "react";
import { useToast } from "@/hooks/use-toast";
import { io, Socket } from "socket.io-client";

// Basic configuration for STUN servers (using public Google STUN server)
const peerConnectionConfig = {
	iceServers: [
		{ urls: "stun:stun.l.google.com:19302" },
		// Add TURN servers here if needed for NAT traversal
	],
};

// Define message structure for chat
interface ChatMessage {
	id: string;
	sender: "local" | "remote";
	text: string;
	timestamp: number;
}

export function useWebRTC() {
	const { toast } = useToast();
	const [localStream, setLocalStream] = useState<MediaStream | null>(null);
	const [remoteStreams, setRemoteStreams] = useState<
		Record<string, MediaStream>
	>({}); // Store multiple remote streams (socketId -> stream)
	const [isCallActive, setIsCallActive] = useState(false); // Simplified: active if connected to socket and potentially peers
	const [isScreenSharing, setIsScreenSharing] = useState(false);
	const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
	const [connectionStatus, setConnectionStatus] =
		useState<RTCPeerConnectionState>("disconnected");
	const [socket, setSocket] = useState<Socket | null>(null);
	const [socketId, setSocketId] = useState<string | null>(null);
	const [roomId, setRoomId] = useState<string | null>(null); // Track the current room

	// Refs for peer connections (socketId -> RTCPeerConnection) and data channels
	const peerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({});
	const dataChannelsRef = useRef<Record<string, RTCDataChannel>>({});
	const screenStreamRef = useRef<MediaStream | null>(null);
	const originalVideoTrackRef = useRef<MediaStreamTrack | null>(null);

	// Forward declaration for handleHangUp
	const handleHangUpRef = useRef<() => void>(() => {});

	// --- Socket.IO Connection ---
	useEffect(() => {
		// Connect to the Socket.IO server
		// Ensure the server URL matches your setup (HTTPS if server uses HTTPS)
		// Use window.location.origin to connect to the same host/port Next.js is served from
		const serverUrl =
			typeof window !== "undefined" ? window.location.origin : ""; // Get base URL dynamically
		console.log("Connecting to Socket.IO server at:", serverUrl);

		const newSocket = io(serverUrl, {
			// path: "/mediasoup", // Remove if not using mediasoup path on server
			transports: ["websocket"], // Ensure websocket transport
			// Add secure: true if your server enforces HTTPS and you have valid certs locally
			// secure: true, // Might be needed for wss:// connection
			// rejectUnauthorized: false, // ONLY for local dev with self-signed certs
		});

		setSocket(newSocket);

		newSocket.on("connect", () => {
			console.log("Socket connected:", newSocket.id);
			setSocketId(newSocket.id!);
			setIsCallActive(true); // Considered "active" once socket connects
			toast({
				title: "Connected",
				description: "Connected to signaling server.",
			});
			// Automatically join a default room or prompt user
			const defaultRoom = "general-room"; // Or get from URL, state, etc.
			joinRoom(defaultRoom);
		});

		newSocket.on("connect_error", (error) => {
			console.error("Socket connection error:", error);
			toast({
				title: "Connection Error",
				description: `Failed to connect to signaling server: ${error.message}`,
				variant: "destructive",
			});
			setIsCallActive(false);
		});

		newSocket.on("disconnect", (reason) => {
			console.log("Socket disconnected:", reason);
			toast({
				title: "Disconnected",
				description: `Disconnected from signaling server: ${reason}`,
				variant: "destructive",
			});
			handleHangUpRef.current(); // Clean up everything on disconnect
			setSocketId(null);
			setIsCallActive(false);
			setRoomId(null);
		});

		// --- Signaling Event Listeners ---
		newSocket.on("peer-joined", (peerSocketId: string) => {
			console.log(`Peer ${peerSocketId} joined the room`);
			toast({
				title: "Peer Joined",
				description: `User ${peerSocketId.substring(0, 6)}... joined.`,
			});
			// Initiate connection to the new peer
			createPeerConnection(peerSocketId, true); // true indicates this client is the initiator
		});

		newSocket.on("existing-peers", (peerSocketIds: string[]) => {
			console.log(`Existing peers in room:`, peerSocketIds);
			peerSocketIds.forEach((peerSocketId) => {
				if (peerSocketId !== newSocket.id) {
					createPeerConnection(peerSocketId, true); // Initiate connection to existing peers
				}
			});
		});

		newSocket.on("peer-left", (peerSocketId: string) => {
			console.log(`Peer ${peerSocketId} left the room`);
			toast({
				title: "Peer Left",
				description: `User ${peerSocketId.substring(0, 6)}... left.`,
			});
			closePeerConnection(peerSocketId);
		});

		newSocket.on(
			"offer",
			async (data: {
				senderSocketId: string;
				sdp: RTCSessionDescriptionInit;
			}) => {
				console.log(`Received offer from ${data.senderSocketId}`);
				const pc = createPeerConnection(data.senderSocketId, false); // false: not the initiator
				if (pc) {
					await handleOffer(data.sdp, pc, data.senderSocketId);
				}
			}
		);

		newSocket.on(
			"answer",
			async (data: {
				senderSocketId: string;
				sdp: RTCSessionDescriptionInit;
			}) => {
				console.log(`Received answer from ${data.senderSocketId}`);
				const pc = peerConnectionsRef.current[data.senderSocketId];
				if (pc) {
					await handleAnswer(data.sdp, pc);
				} else {
					console.warn(
						`Received answer from ${data.senderSocketId} but no peer connection found.`
					);
				}
			}
		);

		newSocket.on(
			"ice-candidate",
			async (data: {
				senderSocketId: string;
				candidate: RTCIceCandidateInit;
			}) => {
				// console.log(`Received ICE candidate from ${data.senderSocketId}`); // Can be verbose
				const pc = peerConnectionsRef.current[data.senderSocketId];
				if (pc) {
					await handleIceCandidate(data.candidate, pc);
				} else {
					console.warn(
						`Received ICE candidate from ${data.senderSocketId} but no peer connection found.`
					);
				}
			}
		);

		return () => {
			console.log("Cleaning up socket connection");
			newSocket.disconnect();
			setSocket(null);
			setSocketId(null);
			handleHangUpRef.current(); // Ensure cleanup on component unmount
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [toast]); // Initial setup effect

	// Function to join a room
	const joinRoom = useCallback(
		(newRoomId: string) => {
			if (socket && newRoomId) {
				console.log(`Attempting to join room: ${newRoomId}`);
				// Leave previous room if any
				if (roomId) {
					console.log(`Leaving previous room: ${roomId}`);
					// Potentially clean up connections related to the old room here
					Object.keys(peerConnectionsRef.current).forEach(closePeerConnection);
					socket.emit("leave-room", roomId); // Assuming server handles this
				}
				socket.emit("join-room", newRoomId);
				setRoomId(newRoomId);
			}
		},
		[socket, roomId]
	);

	// --- Media Handling ---

	const getMedia = useCallback(
		async (
			constraints: MediaStreamConstraints = { video: true, audio: true }
		) => {
			try {
				const stream = await navigator.mediaDevices.getUserMedia(constraints);
				setLocalStream(stream);
				if (stream.getVideoTracks().length > 0) {
					originalVideoTrackRef.current = stream.getVideoTracks()[0];
				} else {
					originalVideoTrackRef.current = null;
				}
				// If already connected to peers, add tracks
				Object.values(peerConnectionsRef.current).forEach((pc) => {
					stream.getTracks().forEach((track) => {
						const sender = pc
							.getSenders()
							.find((s) => s.track?.kind === track.kind);
						if (sender) {
							sender
								.replaceTrack(track)
								.catch((e) => console.error("Error replacing track:", e));
						} else {
							pc.addTrack(track, stream);
						}
					});
				});

				return stream;
			} catch (error) {
				console.error("Error accessing media devices.", error);
				toast({
					title: "Media Error",
					description:
						"Could not access camera or microphone. Please check permissions.",
					variant: "destructive",
				});
				return null;
			}
		},
		[toast]
	); // Removed peerConnectionsRef dependency for stability

	const stopMedia = useCallback(() => {
		if (localStream) {
			localStream.getTracks().forEach((track) => track.stop());
			setLocalStream(null);
			originalVideoTrackRef.current = null;
		}
		if (screenStreamRef.current) {
			screenStreamRef.current.getTracks().forEach((track) => track.stop());
			screenStreamRef.current = null;
			setIsScreenSharing(false);
		}
	}, [localStream]);

	// --- Peer Connection Logic ---

	const closePeerConnection = useCallback((peerSocketId: string) => {
		console.log(`Closing peer connection with ${peerSocketId}`);
		const pc = peerConnectionsRef.current[peerSocketId];
		if (pc) {
			pc.close();
			delete peerConnectionsRef.current[peerSocketId];
		}
		const dc = dataChannelsRef.current[peerSocketId];
		if (dc) {
			dc.close();
			delete dataChannelsRef.current[peerSocketId];
		}
		setRemoteStreams((prev) => {
			const newState = { ...prev };
			delete newState[peerSocketId];
			return newState;
		});
		// Optionally update connection status if needed, though individual pc state is better
		// If this was the last peer, maybe set overall status to disconnected?
		if (Object.keys(peerConnectionsRef.current).length === 0) {
			setConnectionStatus("disconnected");
		}
	}, []);

	const createPeerConnection = useCallback(
		(targetSocketId: string, isInitiator: boolean) => {
			if (peerConnectionsRef.current[targetSocketId]) {
				console.warn(`Peer connection with ${targetSocketId} already exists.`);
				return peerConnectionsRef.current[targetSocketId];
			}
			if (!socket) {
				console.error("Socket not connected, cannot create peer connection.");
				return null;
			}
			if (!localStream) {
				console.warn(
					"Local stream not ready, creating peer connection without tracks initially."
				);
				// Consider calling getMedia first or waiting
				// return null; // Or proceed without tracks initially
			}

			console.log(
				`Creating peer connection with ${targetSocketId}, Initiator: ${isInitiator}`
			);
			const pc = new RTCPeerConnection(peerConnectionConfig);
			peerConnectionsRef.current[targetSocketId] = pc;

			pc.onicecandidate = (event) => {
				if (event.candidate && socket) {
					// console.log(`Sending ICE candidate to ${targetSocketId}:`, event.candidate); // Verbose
					socket.emit("ice-candidate", {
						targetSocketId: targetSocketId,
						candidate: event.candidate,
					});
				}
			};

			pc.ontrack = (event) => {
				console.log(
					`Remote track received from ${targetSocketId}:`,
					event.track,
					event.streams[0]
				);
				if (event.streams && event.streams[0]) {
					setRemoteStreams((prev) => ({
						...prev,
						[targetSocketId]: event.streams[0],
					}));
				} else {
					// Fallback for older browsers or streams without track association
					const existingStream = remoteStreams[targetSocketId];
					if (existingStream) {
						existingStream.addTrack(event.track);
						setRemoteStreams((prev) => ({
							...prev,
							[targetSocketId]: existingStream,
						})); // Trigger update
					} else {
						const newStream = new MediaStream();
						newStream.addTrack(event.track);
						setRemoteStreams((prev) => ({
							...prev,
							[targetSocketId]: newStream,
						}));
					}
				}
			};

			pc.ondatachannel = (event) => {
				console.log(`Remote data channel received from ${targetSocketId}`);
				const dataChannel = event.channel;
				dataChannelsRef.current[targetSocketId] = dataChannel;
				setupDataChannelEvents(dataChannel, targetSocketId); // Pass targetSocketId for context
			};

			pc.onconnectionstatechange = () => {
				const newState = pc.connectionState;
				console.log(
					`Connection state with ${targetSocketId} changed:`,
					newState
				);
				// Update overall status based on the *first* connected peer for simplicity
				// A more robust solution would track states individually or differently
				if (newState === "connected" && connectionStatus !== "connected") {
					setConnectionStatus("connected");
					toast({
						title: "Peer Connected",
						description: `Connected to ${targetSocketId.substring(0, 6)}...`,
					});
				} else if (["disconnected", "failed", "closed"].includes(newState)) {
					// If one peer disconnects, just remove them, don't necessarily end the whole call
					closePeerConnection(targetSocketId);
					if (Object.keys(peerConnectionsRef.current).length === 0) {
						setConnectionStatus("disconnected"); // Back to disconnected if last peer leaves
					}
				} else if (
					newState === "connecting" &&
					connectionStatus !== "connected"
				) {
					setConnectionStatus("connecting");
				}
			};

			// Add local tracks if available
			if (localStream) {
				localStream.getTracks().forEach((track) => {
					console.log(
						`Adding local track to PC with ${targetSocketId}:`,
						track.kind
					);
					pc.addTrack(track, localStream);
				});
			} else {
				console.warn(
					`No local stream available when creating peer connection with ${targetSocketId}. Tracks can be added later.`
				);
				// Example: Add transceivers for future tracks
				// pc.addTransceiver('video', { direction: 'sendrecv' });
				// pc.addTransceiver('audio', { direction: 'sendrecv' });
			}

			// If initiator, create the data channel
			if (isInitiator) {
				console.log(`Creating data channel for ${targetSocketId}`);
				const dataChannel = pc.createDataChannel("chat");
				dataChannelsRef.current[targetSocketId] = dataChannel;
				setupDataChannelEvents(dataChannel, targetSocketId);
				// Create offer after setting up data channel and tracks
				createOffer(pc, targetSocketId);
			}

			return pc;
		},
		[
			socket,
			localStream,
			closePeerConnection,
			toast,
			connectionStatus,
			remoteStreams,
		]
	); // Added dependencies

	const setupDataChannelEvents = useCallback(
		(channel: RTCDataChannel, peerSocketId: string) => {
			channel.onopen = () => {
				console.log(`Data channel with ${peerSocketId} opened`);
				// Maybe only toast on the first channel open?
				// toast({ title: "Chat Ready", description: `Chat channel with ${peerSocketId.substring(0,6)}... is now open.` });
			};
			channel.onmessage = (event) => {
				console.log(`Message received from ${peerSocketId}:`, event.data);
				try {
					const messageData = JSON.parse(event.data);
					// Basic validation
					if (messageData.text && typeof messageData.text === "string") {
						const newMessage: ChatMessage = {
							id: `remote-${peerSocketId}-${Date.now()}`, // Include peer ID
							sender: "remote", // Could potentially use peerSocketId as sender identifier
							text: messageData.text,
							timestamp: Date.now(),
						};
						setChatMessages((prev) => [...prev, newMessage]);
					} else {
						console.warn(
							`Received malformed chat message from ${peerSocketId}:`,
							event.data
						);
					}
				} catch (e) {
					console.error(
						`Failed to parse incoming message from ${peerSocketId}:`,
						event.data,
						e
					);
					const fallbackMessage: ChatMessage = {
						id: `remote-fallback-${peerSocketId}-${Date.now()}`,
						sender: "remote",
						text: `Received raw data: ${event.data}`,
						timestamp: Date.now(),
					};
					setChatMessages((prev) => [...prev, fallbackMessage]);
				}
			};
			channel.onclose = () => {
				console.log(`Data channel with ${peerSocketId} closed`);
				delete dataChannelsRef.current[peerSocketId]; // Clean up ref
				// toast({ title: "Chat Disconnected", description: `Chat channel with ${peerSocketId.substring(0,6)}... has closed.` });
			};
			channel.onerror = (error) => {
				console.error(`Data channel error with ${peerSocketId}:`, error);
				toast({
					title: "Chat Error",
					description: `An error occurred with the chat channel to ${peerSocketId.substring(
						0,
						6
					)}...`,
					variant: "destructive",
				});
			};
		},
		[toast]
	);

	// --- Signaling Actions ---

	const createOffer = useCallback(
		async (pc: RTCPeerConnection, targetSocketId: string) => {
			if (!socket) {
				console.error("Socket not available to send offer.");
				toast({
					title: "Signaling Error",
					description: "Cannot send offer, socket disconnected.",
					variant: "destructive",
				});
				return;
			}
			if (!pc) {
				console.error(`Peer connection for ${targetSocketId} not found.`);
				return;
			}

			try {
				console.log(`Creating offer for ${targetSocketId}...`);
				const offer = await pc.createOffer();
				await pc.setLocalDescription(offer);
				console.log(
					`Offer created for ${targetSocketId} and set as local description.`
				);

				socket.emit("offer", {
					targetSocketId: targetSocketId,
					sdp: pc.localDescription,
				});
				console.log(`Offer sent to ${targetSocketId}`);
			} catch (error) {
				console.error(`Error creating offer for ${targetSocketId}:`, error);
				toast({
					title: "Offer Error",
					description: `Failed to create WebRTC offer for ${targetSocketId.substring(
						0,
						6
					)}...`,
					variant: "destructive",
				});
			}
		},
		[socket, toast]
	);

	const handleOffer = useCallback(
		async (
			offerSdp: RTCSessionDescriptionInit,
			pc: RTCPeerConnection,
			senderSocketId: string
		) => {
			if (!socket) {
				console.error("Socket not available to send answer.");
				toast({
					title: "Signaling Error",
					description: "Cannot send answer, socket disconnected.",
					variant: "destructive",
				});
				return;
			}
			if (!pc) {
				console.error(`Peer connection for ${senderSocketId} not found.`);
				return;
			}

			if (!localStream) {
				await getMedia(); // Ensure media is available before setting remote description and answering
			}
			if (
				pc
					.getReceivers()
					.some((r) => r.track?.kind === "video" || r.track?.kind === "audio")
			) {
				console.warn(
					"Handling offer but local stream is not ready. Getting media first."
				);
				// Re-check pc existence in case getMedia fails or is async in a way that cleans up
				if (!peerConnectionsRef.current[senderSocketId]) {
					console.error(
						`Peer connection for ${senderSocketId} disappeared after getMedia.`
					);
					return;
				}
				// Re-add tracks if they weren't added initially
				if (localStream !== null) {
					// Check again after getMedia
					localStream.getTracks().forEach((track) => {
						if (!pc.getSenders().find((s) => s.track === track)) {
							console.log(
								`Adding track ${track.kind} after getMedia for ${senderSocketId}`
							);
							pc.addTrack(track, localStream);
						}
					});
				} else {
					console.error(
						"Failed to get local media, cannot proceed with offer handling."
					);
					toast({
						title: "Media Error",
						description: "Failed to get media, cannot accept call.",
						variant: "destructive",
					});
					return; // Stop if media failed
				}
			}

			try {
				console.log(
					`Setting remote description (offer) from ${senderSocketId}`
				);
				await pc.setRemoteDescription(new RTCSessionDescription(offerSdp));
				console.log(`Creating answer for ${senderSocketId}...`);
				const answer = await pc.createAnswer();
				await pc.setLocalDescription(answer);
				console.log(
					`Answer created for ${senderSocketId} and set as local description.`
				);

				socket.emit("answer", {
					targetSocketId: senderSocketId,
					sdp: pc.localDescription,
				});
				console.log(`Answer sent to ${senderSocketId}`);
			} catch (error) {
				console.error(
					`Error handling offer or creating answer for ${senderSocketId}:`,
					error
				);
				toast({
					title: "Offer/Answer Error",
					description: `Failed to process offer/create answer for ${senderSocketId.substring(
						0,
						6
					)}...`,
					variant: "destructive",
				});
			}
		},
		[socket, toast, localStream, getMedia]
	);

	const handleAnswer = useCallback(
		async (answerSdp: RTCSessionDescriptionInit, pc: RTCPeerConnection) => {
			if (!pc) {
				console.error("Peer connection not found to handle answer.");
				return;
			}
			// Find targetSocketId associated with this pc (needed for logging/debugging)
			const targetSocketId = Object.keys(peerConnectionsRef.current).find(
				(id) => peerConnectionsRef.current[id] === pc
			);

			try {
				console.log(
					`Setting remote description (answer) from ${
						targetSocketId || "unknown peer"
					}`
				);
				await pc.setRemoteDescription(new RTCSessionDescription(answerSdp));
				console.log(
					`Remote description (answer) set successfully for ${
						targetSocketId || "unknown peer"
					}.`
				);
			} catch (error) {
				console.error(
					`Error setting remote description from answer for ${
						targetSocketId || "unknown peer"
					}:`,
					error
				);
				toast({
					title: "Answer Error",
					description: "Failed to set remote description from answer.",
					variant: "destructive",
				});
			}
		},
		[toast]
	);

	const handleIceCandidate = useCallback(
		async (candidate: RTCIceCandidateInit, pc: RTCPeerConnection) => {
			if (!pc) {
				console.error("Peer connection not found to add ICE candidate.");
				return;
			}
			// Find targetSocketId associated with this pc (needed for logging/debugging)
			const targetSocketId = Object.keys(peerConnectionsRef.current).find(
				(id) => peerConnectionsRef.current[id] === pc
			);

			if (!candidate?.candidate) {
				console.warn(
					`Attempted to add null or empty ICE candidate for ${
						targetSocketId || "unknown peer"
					}`
				);
				return;
			}
			try {
				// console.log(`Adding ICE candidate for ${targetSocketId || 'unknown peer'}:`, candidate); // Verbose
				await pc.addIceCandidate(new RTCIceCandidate(candidate));
				// console.log(`ICE candidate added successfully for ${targetSocketId || 'unknown peer'}.`);
			} catch (error) {
				// Ignore expected errors if candidate arrives before remote description is set
				if (
					`${error}`.includes("remote description is not set") ||
					`${error}`.includes("state is closed")
				) {
					// console.warn(`Ignoring expected ICE candidate error for ${targetSocketId || 'unknown peer'}: ${error}`);
				} else {
					console.error(
						`Error adding received ICE candidate for ${
							targetSocketId || "unknown peer"
						}:`,
						error
					);
					toast({
						title: "ICE Error",
						description: `Failed to add ICE candidate for ${targetSocketId?.substring(
							0,
							6
						)}...`,
						variant: "destructive",
					});
				}
			}
		},
		[toast]
	);

	// --- Call Control ---

	const handleHangUp = useCallback(() => {
		console.log("Hanging up all connections.");
		// Close all peer connections and data channels
		Object.keys(peerConnectionsRef.current).forEach(closePeerConnection);

		stopMedia();
		// remoteStreams are cleared by closePeerConnection
		setIsCallActive(false); // Reflect that we initiated hangup or are disconnected
		setChatMessages([]);
		setConnectionStatus("disconnected");
		// No need to disconnect socket here, as this might be called on socket disconnect too
		// If called manually, the socket disconnect handler will eventually run
		toast({ title: "Call Ended", description: "All connections closed." });
	}, [stopMedia, toast, closePeerConnection]);

	// Update the ref whenever handleHangUp changes
	useEffect(() => {
		handleHangUpRef.current = handleHangUp;
	}, [handleHangUp]);

	// --- Screen Sharing ---

	const toggleScreenSharing = useCallback(async () => {
		console.log("Toggling screen sharing. Current state:", isScreenSharing);
		if (!localStream || Object.keys(peerConnectionsRef.current).length === 0) {
			toast({
				title: "Error",
				description:
					"Cannot share screen without camera access and active peer connections.",
				variant: "destructive",
			});
			return;
		}

		const getActiveVideoSender = (pc: RTCPeerConnection) =>
			pc.getSenders().find((sender) => sender.track?.kind === "video");

		if (isScreenSharing) {
			// Stop screen sharing
			console.log("Stopping screen sharing...");
			if (screenStreamRef.current) {
				screenStreamRef.current.getTracks().forEach((track) => track.stop());
				screenStreamRef.current = null;
			}

			let trackToReplaceWith: MediaStreamTrack | null = null;
			// Try to use the stored original track
			if (
				originalVideoTrackRef.current &&
				originalVideoTrackRef.current.readyState === "live"
			) {
				console.log(
					"Switching back to original camera track:",
					originalVideoTrackRef.current.id
				);
				trackToReplaceWith = originalVideoTrackRef.current;
			} else {
				// Fallback: Try to get camera again
				console.warn(
					"Original video track lost or ended, trying to reacquire camera."
				);
				toast({
					title: "Warning",
					description:
						"Original video track lost, attempting to restart camera.",
				});
				try {
					const newStream = await navigator.mediaDevices.getUserMedia({
						video: true,
					});
					const newVideoTrack = newStream.getVideoTracks()[0];
					if (!newVideoTrack)
						throw new Error("No video track received from getUserMedia");
					originalVideoTrackRef.current = newVideoTrack; // Update ref
					console.log("Reacquired camera track:", newVideoTrack.id);
					trackToReplaceWith = newVideoTrack;
				} catch (error) {
					console.error("Failed to reacquire camera:", error);
					toast({
						title: "Camera Error",
						description: "Failed to restart camera. Stopping video.",
						variant: "destructive",
					});
					trackToReplaceWith = null; // Stop sending video
				}
			}

			// Update all peer connections
			for (const pc of Object.values(peerConnectionsRef.current)) {
				const videoSender = getActiveVideoSender(pc);
				if (videoSender) {
					console.log(
						`Replacing track for peer ${Object.keys(
							peerConnectionsRef.current
						).find((id) => peerConnectionsRef.current[id] === pc)} with ${
							trackToReplaceWith ? "camera" : "null"
						}`
					);
					await videoSender
						.replaceTrack(trackToReplaceWith)
						.catch((e) =>
							console.error("Replace track error (stop sharing):", e)
						);
				}
			}

			// Update local stream preview
			const audioTracks = localStream.getAudioTracks();
			setLocalStream(
				trackToReplaceWith
					? new MediaStream([trackToReplaceWith, ...audioTracks])
					: new MediaStream(audioTracks)
			);

			setIsScreenSharing(false);
			toast({ title: "Screen Sharing Stopped" });
		} else {
			// Start screen sharing
			console.log("Starting screen sharing...");
			try {
				const screenStream = await navigator.mediaDevices.getDisplayMedia({
					video: true,
					audio: false,
				});
				const screenTrack = screenStream.getVideoTracks()[0];
				if (!screenTrack)
					throw new Error("No screen track received from getDisplayMedia");

				console.log("Obtained screen track:", screenTrack.id);

				// Store the current camera track if not already stored or if it's dead
				if (
					!originalVideoTrackRef.current ||
					originalVideoTrackRef.current.readyState !== "live"
				) {
					const currentVideoTrack = localStream.getVideoTracks()[0];
					if (currentVideoTrack) {
						console.log(
							"Storing current video track as original:",
							currentVideoTrack.id
						);
						originalVideoTrackRef.current = currentVideoTrack;
					} else {
						console.warn(
							"Cannot store original video track, none found in localStream."
						);
						// If no camera track exists, we can't switch back easily later.
						// Decide how to handle this - maybe prevent screen share if no camera?
					}
				}

				screenStreamRef.current = screenStream; // Store screen stream ref

				// Update all peer connections
				for (const pc of Object.values(peerConnectionsRef.current)) {
					const videoSender = getActiveVideoSender(pc);
					if (videoSender) {
						console.log(
							`Replacing track for peer ${Object.keys(
								peerConnectionsRef.current
							).find(
								(id) => peerConnectionsRef.current[id] === pc
							)} with screen`
						);
						await videoSender
							.replaceTrack(screenTrack)
							.catch((e) =>
								console.error("Replace track error (start sharing):", e)
							);
					} else {
						console.warn(
							`No video sender found for peer ${Object.keys(
								peerConnectionsRef.current
							).find(
								(id) => peerConnectionsRef.current[id] === pc
							)}, cannot share screen.`
						);
					}
				}

				// Update local stream preview
				const audioTracks = localStream.getAudioTracks();
				setLocalStream(new MediaStream([screenTrack, ...audioTracks]));

				screenTrack.onended = () => {
					console.log("Screen sharing track ended (onended event).");
					// Check if we are *still* screen sharing according to state
					// Use a state snapshot or ref if needed, direct check might be stale
					setIsScreenSharing((currentIsScreenSharing) => {
						if (currentIsScreenSharing) {
							console.log(
								"Detected screen share ended via onended, attempting to switch back to camera..."
							);
							// Trigger the toggle function again to switch back
							// Needs to be async or schedule the call
							Promise.resolve().then(toggleScreenSharing); // Schedule async to avoid issues
							return true; // Keep state as is for now, toggle will handle it
						} else {
							console.log(
								"Screen track ended, but state indicates sharing is already stopped."
							);
							return false;
						}
					});
				};

				setIsScreenSharing(true);
				toast({ title: "Screen Sharing Started" });
			} catch (error) {
				console.error("Error starting screen sharing:", error);
				if (error instanceof Error) {
					toast({
						title: "Screen Share Error",
						description: `Could not start screen sharing: ${error.message}`,
						variant: "destructive",
					});
				}
			}
		}
	}, [isScreenSharing, localStream, toast, getMedia]); // Added getMedia dependency

	// --- Chat ---

	const sendMessage = useCallback(
		(text: string) => {
			if (!text.trim()) {
				toast({
					title: "Empty Message",
					description: "Cannot send an empty message.",
				});
				return;
			}

			const messageData = JSON.stringify({ text });
			let messageSent = false;

			// Send to all connected peers via data channels
			Object.entries(dataChannelsRef.current).forEach(
				([peerSocketId, channel]) => {
					if (channel && channel.readyState === "open") {
						try {
							channel.send(messageData);
							messageSent = true;
							console.log(`Message sent to ${peerSocketId}`);
						} catch (error) {
							console.error(
								`Failed to send message to ${peerSocketId}:`,
								error
							);
							toast({
								title: "Chat Error",
								description: `Could not send message to ${peerSocketId.substring(
									0,
									6
								)}...`,
								variant: "destructive",
							});
						}
					} else {
						console.warn(
							`Data channel to ${peerSocketId} not ready or available.`
						);
					}
				}
			);

			if (messageSent) {
				const newMessage: ChatMessage = {
					id: `local-${socketId}-${Date.now()}`,
					sender: "local",
					text: text,
					timestamp: Date.now(),
				};
				setChatMessages((prev) => [...prev, newMessage]);
			} else {
				console.error("No open data channels to send message.");
				toast({
					title: "Chat Error",
					description: "Cannot send message. No active chat connections.",
					variant: "destructive",
				});
			}
		},
		[socketId, toast]
	); // Depends on socketId for unique message ID

	// --- Return State and Actions ---
	return {
		socket,
		socketId,
		roomId,
		localStream,
		// Combine remote streams into an array for easier rendering
		remoteStreams: Object.values(remoteStreams), // Array of MediaStream
		isCallActive,
		isScreenSharing,
		chatMessages,
		connectionStatus, // Overall connection status (simplified)
		getMedia,
		stopMedia,
		// createOffer, // Offer is now created internally by createPeerConnection
		// handleOffer, handleAnswer, handleIceCandidate // Handled internally by socket events
		joinRoom, // Expose function to join rooms
		handleHangUp,
		toggleScreenSharing,
		sendMessage,
	};
}
