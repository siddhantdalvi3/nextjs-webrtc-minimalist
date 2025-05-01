"use client"; // This page needs client-side interaction for WebRTC

import React, { useState, useRef, useCallback } from "react";
import VideoPlayer from "@/components/video-player";
import ChatInterface from "@/components/chat-interface";
import CallControls from "@/components/call-controls";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useWebRTC } from "@/hooks/use-webrtc";

// --- Component ---

export default function Home() {
	const { toast } = useToast();
	const {
		localStream,
		remoteStream,
		isCalling,
		isCallActive,
		isScreenSharing,
		chatMessages,
		connectionStatus,
		localOfferSdpString, // Get SDP from hook
		localAnswerSdpString, // Get SDP from hook
		getMedia,
		stopMedia,
		createOffer,
		handleOffer,
		handleAnswer,
		handleIceCandidate,
		handleHangUp,
		toggleScreenSharing,
		sendMessage,
	} = useWebRTC();

	// State for basic media controls (mute/video enable)
	const [isMuted, setIsMuted] = useState(false);
	const [isVideoEnabled, setIsVideoEnabled] = useState(true);

	// Refs for video elements (optional, direct binding is also possible)
	const localVideoRef = useRef<HTMLVideoElement>(null);
	const remoteVideoRef = useRef<HTMLVideoElement>(null);

	// State for mock signaling text areas (for receiving remote data)
	const [remoteOfferSdp, setRemoteOfferSdp] = useState(""); // For remote offer input
	const [remoteAnswerSdp, setRemoteAnswerSdp] = useState(""); // For remote answer input
	const [remoteIceCandidateSdp, setRemoteIceCandidateSdp] = useState(""); // For remote candidates input

	// -- Media Control Handlers --
	const toggleMute = useCallback(() => {
		if (!localStream) return;
		localStream.getAudioTracks().forEach((track) => {
			track.enabled = !track.enabled;
		});
		setIsMuted((prev) => !prev);
		toast({ title: `Microphone ${!isMuted ? "Muted" : "Unmuted"}` });
	}, [localStream, isMuted, toast]);

	const toggleVideo = useCallback(() => {
		if (!localStream || isScreenSharing) return; // Don't toggle camera if screen sharing
		localStream.getVideoTracks().forEach((track) => {
			track.enabled = !track.enabled;
		});
		setIsVideoEnabled((prev) => !prev);
		toast({ title: `Camera ${!isVideoEnabled ? "Enabled" : "Disabled"}` });
	}, [localStream, isScreenSharing, isVideoEnabled, toast]);

	// Function to initialize media and start call offer process
	const startCallProcess = async () => {
		const stream = await getMedia(); // Request media
		if (stream) {
			setIsVideoEnabled(true); // Assume video starts enabled
			setIsMuted(false); // Assume audio starts unmuted
			// The createOffer logic is now inside the hook,
			// but we still need to trigger it.
			// We also need to wait for getMedia to finish setting the localStream
			// A slight delay or a state check might be needed if createOffer relies immediately on localStream
			// For simplicity, let's assume the hook handles the timing or call createOffer after a short delay/effect.
			// Or better: modify the hook so createOffer can be called safely after getMedia resolves.
			setTimeout(() => {
				// Using setTimeout as a simple way to ensure state update
				createOffer();
			}, 100); // Small delay
		} else {
			toast({
				title: "Media Failed",
				description: "Could not start call without media access.",
				variant: "destructive",
			});
		}
	};

	// --- Mock Signaling Handlers ---

	// In a real app, these would be triggered by messages from the signaling server.
	const handleReceiveOffer = () => {
		try {
			const parsedOffer = JSON.parse(remoteOfferSdp); // Parse from the input field
			if (parsedOffer.type === "offer" && parsedOffer.sdp) {
				// We need local media before handling the offer
				getMedia().then((stream) => {
					if (stream) {
						setIsVideoEnabled(true);
						setIsMuted(false);
						// Delay slightly to ensure state propagation
						setTimeout(() => handleOffer(parsedOffer), 100);
					} else {
						toast({
							title: "Media Error",
							description: "Cannot accept call without media access.",
							variant: "destructive",
						});
					}
				});
			} else {
				throw new Error("Invalid offer format.");
			}
		} catch (e) {
			console.error("Invalid Offer SDP:", e);
			toast({
				title: "Signaling Error",
				description: "Could not parse the provided offer SDP.",
				variant: "destructive",
			});
		}
	};

	const handleReceiveAnswer = () => {
		try {
			const parsedAnswer = JSON.parse(remoteAnswerSdp); // Parse from the input field
			if (parsedAnswer.type === "answer" && parsedAnswer.sdp) {
				handleAnswer(parsedAnswer);
			} else {
				throw new Error("Invalid answer format.");
			}
		} catch (e) {
			console.error("Invalid Answer SDP:", e);
			toast({
				title: "Signaling Error",
				description: "Could not parse the provided answer SDP.",
				variant: "destructive",
			});
		}
	};

	const handleReceiveIceCandidate = () => {
		try {
			const candidates = JSON.parse(remoteIceCandidateSdp); // Parse from the input field
			if (Array.isArray(candidates)) {
				candidates.forEach((candidate) => {
					if (
						candidate.candidate &&
						candidate.sdpMid &&
						candidate.sdpMLineIndex !== undefined
					) {
						handleIceCandidate(candidate);
					} else {
						console.warn("Skipping invalid ICE candidate format:", candidate);
					}
				});
			} else if (
				candidates.candidate &&
				candidates.sdpMid &&
				candidates.sdpMLineIndex !== undefined
			) {
				// Handle single candidate object as well
				handleIceCandidate(candidates);
			} else {
				throw new Error(
					"Invalid ICE candidate format. Expecting an object or array of objects."
				);
			}
			setRemoteIceCandidateSdp(""); // Clear after processing
		} catch (e) {
			console.error("Invalid ICE Candidate JSON:", e);
			if (e instanceof Error) {
				toast({
					title: "Signaling Error",
					description: `Could not parse ICE candidate(s): ${e.message}`,
					variant: "destructive",
				});
			}
		}
	};

	// --- Effects ---
	// No longer need the effect trying to access internal ref.
	// The hook now provides localOfferSdpString and localAnswerSdpString directly.

	return (
		<div className="container mx-auto p-4 min-h-screen flex flex-col gap-4">
			<header className="text-center py-4">
				<h1 className="text-3xl font-bold text-primary">PeerLink</h1>
				<p className="text-muted-foreground">WebRTC Video, Voice & Chat</p>
			</header>

			{/* Connection Status Alert */}
			<Alert
				variant={
					connectionStatus === "connected"
						? "default"
						: connectionStatus === "failed"
						? "destructive"
						: "default"
				}
				className="mb-4"
			>
				<Terminal className="h-4 w-4" />
				<AlertTitle>Connection Status: {connectionStatus}</AlertTitle>
				<AlertDescription>
					{connectionStatus === "new" && "Initializing connection..."}
					{connectionStatus === "connecting" &&
						"Attempting to connect to peer..."}
					{connectionStatus === "connected" && "Successfully connected."}
					{connectionStatus === "disconnected" && "Not connected."}
					{connectionStatus === "failed" &&
						"Connection failed. Please check signaling or network."}
					{connectionStatus === "closed" && "Connection closed."}
				</AlertDescription>
			</Alert>

			{/* Mock Signaling UI */}
			<Card>
				<CardHeader>
					<CardTitle>Mock Signaling (Manual Copy/Paste)</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					{/* Offer Area */}
					<div>
						<Label htmlFor="offerSdp">
							Offer SDP (From Peer A: Copy this &amp; Paste below for Peer B.
							For Peer B: Paste Peer A's offer here.)
						</Label>
						<Textarea
							id="offerSdp"
							value={localOfferSdpString}
							onChange={(e) => setRemoteOfferSdp(e.target.value)}
							rows={4}
							placeholder="Generated Offer SDP appears here (if Peer A) / Paste Peer A's Offer SDP here (if Peer B)"
							readOnly={!!localOfferSdpString}
						/>
						<Button
							onClick={handleReceiveOffer}
							disabled={
								isCallActive ||
								isCalling ||
								!remoteOfferSdp ||
								!!localOfferSdpString
							}
							className="mt-2"
						>
							Receive Offer (Peer B)
						</Button>
					</div>
					{/* Answer Area */}
					<div>
						<Label htmlFor="answerSdp">
							Answer SDP (From Peer B: Copy this &amp; Paste below for Peer A.
							For Peer A: Paste Peer B's answer here.)
						</Label>
						<Textarea
							id="answerSdp"
							value={localAnswerSdpString}
							onChange={(e) => setRemoteAnswerSdp(e.target.value)}
							rows={4}
							placeholder="Generated Answer SDP appears here (if Peer B) / Paste Peer B's Answer SDP here (if Peer A)"
							readOnly={!!localAnswerSdpString}
						/>
						<Button
							onClick={handleReceiveAnswer}
							disabled={
								isCallActive ||
								!isCalling ||
								!remoteAnswerSdp ||
								!!localAnswerSdpString
							}
							className="mt-2"
						>
							Receive Answer (Peer A)
						</Button>
					</div>
					{/* ICE Candidate Area */}
					<div>
						<Label htmlFor="iceCandidateSdp">
							Remote ICE Candidates (Paste candidates from other peer here, JSON
							array or single object)
						</Label>
						<Textarea
							id="iceCandidateSdp"
							value={remoteIceCandidateSdp}
							onChange={(e) => setRemoteIceCandidateSdp(e.target.value)}
							rows={4}
							placeholder="Paste received ICE candidates here (JSON format)..."
						/>
						<Button
							onClick={handleReceiveIceCandidate}
							disabled={
								!remoteIceCandidateSdp ||
								connectionStatus === "connected" ||
								connectionStatus === "closed"
							}
							className="mt-2"
						>
							Add Remote Candidates
						</Button>
					</div>
				</CardContent>
			</Card>

			<main className="flex-grow grid grid-cols-1 md:grid-cols-3 gap-4">
				{/* Video Area */}
				<div className="md:col-span-2 flex flex-col gap-4">
					<VideoPlayer
						stream={localStream}
						isLocal={true}
						isScreen={isScreenSharing}
						muted={true}
						className="border-2 border-primary"
					/>
					<VideoPlayer stream={remoteStream} isLocal={false} />
				</div>

				{/* Chat Area */}
				<div className="md:col-span-1 h-[60vh] md:h-auto">
					<ChatInterface
						messages={chatMessages}
						onSendMessage={sendMessage}
						disabled={!isCallActive}
					/>
				</div>
			</main>

			<footer className="py-4 sticky bottom-0 bg-background/80 backdrop-blur-sm">
				<CallControls
					isCallActive={isCallActive}
					isCalling={isCalling}
					isMuted={isMuted}
					isVideoEnabled={isVideoEnabled}
					isScreenSharing={isScreenSharing}
					onStartCall={startCallProcess} // Use the combined function
					onHangUp={handleHangUp}
					onToggleMute={toggleMute}
					onToggleVideo={toggleVideo}
					onToggleScreenShare={toggleScreenSharing}
				/>
			</footer>
		</div>
	);
}
