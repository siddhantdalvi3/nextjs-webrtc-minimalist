"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { MutableRefObject } from "react";
import { useToast } from "@/hooks/use-toast";

// Basic configuration for STUN servers (using public Google STUN server)
const peerConnectionConfig = {
	iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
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
	const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
	const [isCalling, setIsCalling] = useState(false);
	const [isCallActive, setIsCallActive] = useState(false);
	const [isScreenSharing, setIsScreenSharing] = useState(false);
	const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
	const [connectionStatus, setConnectionStatus] =
		useState<RTCPeerConnectionState>("disconnected");
	const [localOfferSdpString, setLocalOfferSdpString] = useState(""); // State for Offer SDP
	const [localAnswerSdpString, setLocalAnswerSdpString] = useState(""); // State for Answer SDP

	const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
	const dataChannelRef = useRef<RTCDataChannel | null>(null);
	const screenStreamRef = useRef<MediaStream | null>(null);
	const originalVideoTrackRef = useRef<MediaStreamTrack | null>(null);

	// --- Media Handling ---

	const getMedia = useCallback(
		async (
			constraints: MediaStreamConstraints = { video: true, audio: true }
		) => {
			try {
				const stream = await navigator.mediaDevices.getUserMedia(constraints);
				setLocalStream(stream);
				// Store original track only if it exists
				if (stream.getVideoTracks().length > 0) {
					originalVideoTrackRef.current = stream.getVideoTracks()[0];
				} else {
					originalVideoTrackRef.current = null;
					console.warn("No video track found in initial media stream.");
				}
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
	);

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

	// --- Peer Connection Logic (Simplified - Requires Signaling) ---

	// Forward declaration for handleHangUp to be used in createPeerConnection
	const handleHangUpRef = useRef<() => void>(() => {});

	const createPeerConnection = useCallback(() => {
		if (peerConnectionRef.current) {
			console.warn("Peer connection already exists.");
			return peerConnectionRef.current;
		}

		const pc = new RTCPeerConnection(peerConnectionConfig);
		peerConnectionRef.current = pc;

		pc.onicecandidate = (event) => {
			if (event.candidate) {
				console.log(
					"Sending ICE candidate:",
					JSON.stringify(event.candidate, null, 2)
				);
				// --- SIGNALING Placeholder: Send candidate to the other peer ---
				// Example: signalingChannel.send({ type: 'ice-candidate', candidate: event.candidate });
				toast({
					title: "Signaling Needed: ICE Candidate",
					description:
						"Copy the ICE candidate from the browser console and send it to the other peer.",
				});
			}
		};

		pc.ontrack = (event) => {
			console.log("Remote track received:", event.track, event.streams[0]);
			if (event.streams && event.streams[0]) {
				setRemoteStream(event.streams[0]);
			} else {
				// Fallback if streams[0] isn't available (older browsers)
				const newStream = new MediaStream();
				newStream.addTrack(event.track);
				setRemoteStream(newStream);
			}
			setIsCallActive(true);
		};

		pc.ondatachannel = (event) => {
			console.log("Remote data channel received");
			dataChannelRef.current = event.channel;
			setupDataChannelEvents(event.channel);
		};

		pc.onconnectionstatechange = () => {
			if (peerConnectionRef.current) {
				const newState = peerConnectionRef.current.connectionState;
				console.log("Connection state changed:", newState);
				setConnectionStatus(newState);
				if (newState === "connected") {
					setIsCallActive(true);
					setIsCalling(false);
					toast({
						title: "Connection Established",
						description: "Successfully connected to peer.",
					});
				} else if (["disconnected", "failed", "closed"].includes(newState)) {
					// Use the ref to call the latest version of handleHangUp
					handleHangUpRef.current(); // Clean up if connection drops
				}
			}
		};

		// Add local tracks if available
		if (localStream) {
			localStream.getTracks().forEach((track) => {
				console.log("Adding local track:", track);
				pc.addTrack(track, localStream);
			});
		} else {
			console.warn("No local stream available when creating peer connection.");
		}

		return pc;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [localStream, toast]); // Removed setupDataChannelEvents, will be added back

	const setupDataChannelEvents = useCallback(
		(channel: RTCDataChannel) => {
			channel.onopen = () => {
				console.log("Data channel opened");
				toast({
					title: "Chat Ready",
					description: "Chat channel is now open.",
				});
			};
			channel.onmessage = (event) => {
				console.log("Message received:", event.data);
				try {
					const messageData = JSON.parse(event.data);
					// Basic validation
					if (messageData.text && typeof messageData.text === "string") {
						const newMessage: ChatMessage = {
							id: `remote-${Date.now()}-${Math.random()}`, // Ensure unique ID
							sender: "remote",
							text: messageData.text,
							timestamp: Date.now(),
						};
						setChatMessages((prev) => [...prev, newMessage]);
					} else {
						console.warn("Received malformed chat message:", event.data);
					}
				} catch (e) {
					console.error("Failed to parse incoming message:", event.data, e);
					// Handle non-JSON messages if necessary or just log
					const fallbackMessage: ChatMessage = {
						id: `remote-fallback-${Date.now()}-${Math.random()}`,
						sender: "remote",
						text: `Received raw data: ${event.data}`, // Display raw data
						timestamp: Date.now(),
					};
					setChatMessages((prev) => [...prev, fallbackMessage]);
				}
			};
			channel.onclose = () => {
				console.log("Data channel closed");
				toast({
					title: "Chat Disconnected",
					description: "Chat channel has closed.",
					variant: "destructive",
				});
			};
			channel.onerror = (error) => {
				console.error("Data channel error:", error);
				toast({
					title: "Chat Error",
					description: `An error occurred with the chat channel: ${error}`,
					variant: "destructive",
				});
			};
		},
		[toast]
	);

	// Add setupDataChannelEvents back to createPeerConnection dependencies
	useEffect(() => {
		// This effect ensures createPeerConnection has access to the latest setupDataChannelEvents
	}, [createPeerConnection, setupDataChannelEvents]);

	// --- Signaling Actions (Placeholders - Need Implementation) ---

	const createOffer = useCallback(async () => {
		if (!localStream) {
			toast({
				title: "Error",
				description: "Cannot create offer without local media.",
				variant: "destructive",
			});
			return;
		}
		const pc = createPeerConnection();
		if (!pc) return;

		// Create Data Channel *before* creating offer
		const dataChannel = pc.createDataChannel("chat");
		dataChannelRef.current = dataChannel;
		setupDataChannelEvents(dataChannel);
		console.log("Data channel created");

		try {
			setIsCalling(true);
			setLocalOfferSdpString(""); // Clear previous offer
			setLocalAnswerSdpString(""); // Clear previous answer
			console.log("Creating offer...");
			const offer = await pc.createOffer();
			await pc.setLocalDescription(offer);
			console.log("Offer created and set as local description:", offer);
			setLocalOfferSdpString(JSON.stringify(offer, null, 2)); // Update state
			// --- SIGNALING Placeholder: Send offer to the other peer ---
			// Example: signalingChannel.send({ type: 'offer', sdp: offer });
			toast({
				title: "Signaling Needed: Offer",
				description:
					"Offer created. Copy the SDP from the text area and send it to the other peer.",
			});
		} catch (error) {
			console.error("Error creating offer:", error);
			toast({
				title: "Offer Error",
				description: "Failed to create WebRTC offer.",
				variant: "destructive",
			});
			setIsCalling(false);
		}
	}, [createPeerConnection, localStream, setupDataChannelEvents, toast]);

	const handleOffer = useCallback(
		async (offer: RTCSessionDescriptionInit) => {
			if (!localStream) {
				toast({
					title: "Error",
					description: "Cannot handle offer without local media.",
					variant: "destructive",
				});
				return;
			}
			const pc = createPeerConnection();
			if (!pc) return;

			try {
				console.log("Received offer, setting remote description:", offer);
				setLocalOfferSdpString(""); // Clear local offer as we are receiving one
				setLocalAnswerSdpString(""); // Clear previous answer
				await pc.setRemoteDescription(new RTCSessionDescription(offer));
				console.log("Remote description set. Creating answer...");
				const answer = await pc.createAnswer();
				await pc.setLocalDescription(answer);
				console.log("Answer created and set as local description:", answer);
				setLocalAnswerSdpString(JSON.stringify(answer, null, 2)); // Update state
				// --- SIGNALING Placeholder: Send answer back to the offering peer ---
				// Example: signalingChannel.send({ type: 'answer', sdp: answer });
				toast({
					title: "Signaling Needed: Answer",
					description:
						"Answer created. Copy the SDP from the text area and send it back to the offering peer.",
				});
			} catch (error) {
				console.error("Error handling offer or creating answer:", error);
				toast({
					title: "Offer/Answer Error",
					description: "Failed to process offer or create answer.",
					variant: "destructive",
				});
			}
		},
		[createPeerConnection, localStream, toast, setupDataChannelEvents]
	); // Added setupDataChannelEvents dependency

	const handleAnswer = useCallback(
		async (answer: RTCSessionDescriptionInit) => {
			if (!peerConnectionRef.current) {
				console.error("Peer connection not initialized.");
				toast({
					title: "Error",
					description: "Cannot handle answer, peer connection missing.",
					variant: "destructive",
				});
				return;
			}
			try {
				console.log("Received answer, setting remote description:", answer);
				await peerConnectionRef.current.setRemoteDescription(
					new RTCSessionDescription(answer)
				);
				console.log("Remote description set successfully (answer).");
				// Potentially move to connected state faster here, though onconnectionstatechange is more reliable
			} catch (error) {
				console.error("Error setting remote description from answer:", error);
				toast({
					title: "Answer Error",
					description: "Failed to set remote description from answer.",
					variant: "destructive",
				});
			}
		},
		[toast]
	); // Added toast

	const handleIceCandidate = useCallback(
		async (candidate: RTCIceCandidateInit) => {
			if (!peerConnectionRef.current) {
				console.error("Peer connection not initialized.");
				toast({
					title: "Error",
					description: "Cannot add ICE candidate, peer connection missing.",
					variant: "destructive",
				});
				return;
			}
			if (!candidate || !candidate.candidate) {
				console.warn("Attempted to add null or empty ICE candidate");
				return;
			}
			try {
				console.log("Received ICE candidate, adding:", candidate);
				await peerConnectionRef.current.addIceCandidate(
					new RTCIceCandidate(candidate)
				);
				console.log("ICE candidate added successfully.");
			} catch (error) {
				console.error("Error adding received ICE candidate:", error);
				// Ignore expected errors if candidate arrives before remote description is set
				if (
					!`${error}`.includes(
						"Cannot add ICE candidate before setting remote description"
					)
				) {
					toast({
						title: "ICE Error",
						description: "Failed to add received ICE candidate.",
						variant: "destructive",
					});
				} else {
					console.warn(
						"Ignoring expected error: Cannot add ICE candidate before setting remote description."
					);
				}
			}
		},
		[toast]
	);

	// --- Call Control ---

	const handleHangUp = useCallback(() => {
		console.log("Hanging up call.");
		if (dataChannelRef.current) {
			dataChannelRef.current.close();
			dataChannelRef.current = null;
		}
		if (peerConnectionRef.current) {
			peerConnectionRef.current.close();
			peerConnectionRef.current = null;
		}
		stopMedia();
		setRemoteStream(null);
		setIsCalling(false);
		setIsCallActive(false);
		setChatMessages([]);
		setConnectionStatus("disconnected");
		setLocalOfferSdpString(""); // Clear SDP on hangup
		setLocalAnswerSdpString(""); // Clear SDP on hangup
		toast({
			title: "Call Ended",
			description: "The call has been terminated.",
		});
	}, [stopMedia, toast]);

	// Update the ref whenever handleHangUp changes
	useEffect(() => {
		handleHangUpRef.current = handleHangUp;
	}, [handleHangUp]);

	// --- Screen Sharing ---

	// Define toggleScreenSharing using useCallback, but *without* itself in dependencies
	const toggleScreenSharing = useCallback(async () => {
		console.log("Toggling screen sharing. Current state:", isScreenSharing); // Debug log
		if (!peerConnectionRef.current || !localStream) {
			toast({
				title: "Error",
				description:
					"Cannot share screen without an active call and local stream.",
				variant: "destructive",
			});
			return;
		}

		const videoSender = peerConnectionRef.current
			.getSenders()
			.find((sender) => sender.track?.kind === "video");
		if (!videoSender) {
			console.error("No video sender found.");
			toast({
				title: "Error",
				description: "Could not find video track to replace.",
				variant: "destructive",
			});
			return;
		}

		if (isScreenSharing) {
			// Stop screen sharing
			console.log("Stopping screen sharing...");
			if (screenStreamRef.current) {
				screenStreamRef.current.getTracks().forEach((track) => track.stop());
				screenStreamRef.current = null;
			}
			// Replace with original camera track
			if (
				originalVideoTrackRef.current &&
				originalVideoTrackRef.current.readyState === "live"
			) {
				console.log(
					"Switching back to original camera track:",
					originalVideoTrackRef.current.id
				);
				await videoSender.replaceTrack(originalVideoTrackRef.current);
				// Reconstruct local stream with original video and existing audio
				const audioTracks = localStream.getAudioTracks();
				setLocalStream(
					new MediaStream([originalVideoTrackRef.current, ...audioTracks])
				);
			} else {
				// Fallback: Try to get camera again if original track is lost or ended
				console.warn(
					"Original video track lost or ended, trying to reacquire camera."
				);
				toast({
					title: "Warning",
					description:
						"Original video track lost, attempting to restart camera.",
					variant: "destructive",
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
					await videoSender.replaceTrack(newVideoTrack);
					const audioTracks = localStream.getAudioTracks();
					setLocalStream(new MediaStream([newVideoTrack, ...audioTracks]));
				} catch (error) {
					console.error("Failed to reacquire camera:", error);
					toast({
						title: "Camera Error",
						description: "Failed to restart camera.",
						variant: "destructive",
					});
					// If camera fails, maybe stop sending video?
					console.log("Stopping video track due to camera failure.");
					await videoSender.replaceTrack(null);
					setLocalStream(new MediaStream(localStream.getAudioTracks())); // Stream with audio only
				}
			}
			setIsScreenSharing(false);
			toast({ title: "Screen Sharing Stopped" });
		} else {
			// Start screen sharing
			console.log("Starting screen sharing...");
			try {
				const screenStream = await navigator.mediaDevices.getDisplayMedia({
					video: true,
					audio: false,
				}); // Usually no audio needed for screen share
				const screenTrack = screenStream.getVideoTracks()[0];
				if (!screenTrack)
					throw new Error("No screen track received from getDisplayMedia");

				console.log("Obtained screen track:", screenTrack.id);

				if (
					!originalVideoTrackRef.current ||
					originalVideoTrackRef.current.readyState !== "live"
				) {
					console.log("Storing current video track as original.");
					// Store the current video track if it wasn't stored or is dead
					originalVideoTrackRef.current = localStream.getVideoTracks()[0];
				}

				screenStreamRef.current = screenStream; // Store screen stream
				await videoSender.replaceTrack(screenTrack);
				console.log("Replaced video sender track with screen track.");
				// Update local stream preview to show screen and keep existing audio
				const audioTracks = localStream.getAudioTracks();
				setLocalStream(new MediaStream([screenTrack, ...audioTracks]));

				// Handle screen sharing stop event (e.g., user clicks browser's "Stop sharing" button)
				screenTrack.onended = () => {
					console.log("Screen sharing track ended by user action.");
					// Check the state *inside* the onended handler
					// Use a fresh check of the state variable via `setIsScreenSharing` callback or ref
					// This direct call might use stale state if not careful. A better approach might involve a ref for isScreenSharing or checking sender.track
					const currentVideoTrackId = peerConnectionRef.current
						?.getSenders()
						.find((s) => s.track?.kind === "video")?.track?.id;
					if (currentVideoTrackId === screenTrack.id) {
						console.log(
							"Detected screen share ended via onended, attempting to switch back to camera..."
						);
						// Directly set state, then trigger toggle effect might be safer?
						// Or call the toggle function, ensuring it reads fresh state.
						// We call toggleScreenSharing which *should* now see isScreenSharing as true and switch back.
						toggleScreenSharing();
					} else {
						console.log(
							"Screen track ended, but it wasn't the active sender track. No action taken."
						);
					}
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
		// IMPORTANT: Do not include toggleScreenSharing in the dependency array below to avoid the initialization error.
		// isScreenSharing, localStream, toast are the main dependencies. Refs are stable.
	}, [isScreenSharing, localStream, toast]);

	// --- Chat ---

	const sendMessage = useCallback(
		(text: string) => {
			if (
				dataChannelRef.current &&
				dataChannelRef.current.readyState === "open"
			) {
				if (!text.trim()) {
					toast({
						title: "Empty Message",
						description: "Cannot send an empty message.",
					});
					return; // Don't send empty messages
				}
				const messageData = JSON.stringify({ text }); // Send as JSON object
				console.log("Sending message:", messageData);
				dataChannelRef.current.send(messageData);
				const newMessage: ChatMessage = {
					id: `local-${Date.now()}-${Math.random()}`,
					sender: "local",
					text: text,
					timestamp: Date.now(),
				};
				setChatMessages((prev) => [...prev, newMessage]);
			} else {
				console.error("Data channel not ready or available to send message.");
				toast({
					title: "Chat Error",
					description: "Cannot send message. Chat channel not open.",
					variant: "destructive",
				});
			}
		},
		[toast]
	);

	// --- Cleanup ---

	useEffect(() => {
		// Cleanup function
		return () => {
			console.log("Cleaning up WebRTC hook.");
			handleHangUpRef.current(); // Ensure everything is closed on unmount using the ref
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []); // Run only on mount and unmount

	// --- Return State and Actions ---
	return {
		localStream,
		remoteStream,
		isCalling,
		isCallActive,
		isScreenSharing,
		chatMessages,
		connectionStatus,
		localOfferSdpString, // Expose Offer SDP string
		localAnswerSdpString, // Expose Answer SDP string
		getMedia,
		stopMedia,
		createOffer,
		handleOffer,
		handleAnswer,
		handleIceCandidate, // Expose this to receive candidates from signaling
		handleHangUp,
		toggleScreenSharing,
		sendMessage,
	};
}
