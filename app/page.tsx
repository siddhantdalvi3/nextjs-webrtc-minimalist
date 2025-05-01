"use client"; // This page needs client-side interaction for WebRTC

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useWebRTC } from "@/hooks/use-webrtc";
import VideoPlayer from "@/components/video-player";
import ChatInterface from "@/components/chat-interface";
import CallControls from "@/components/call-controls";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { Terminal, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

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
			// Delay slightly to ensure state update before creating offer
			setTimeout(() => {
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

	return (
		<div className="h-screen w-screen flex flex-col bg-background text-foreground">
			{/* Header */}
			<header className="flex items-center justify-between p-2 sm:p-3 border-b shrink-0">
				<h1 className="text-lg sm:text-xl font-semibold text-primary">
					PeerLink
				</h1>
				{/* Connection Status Alert */}
				<Alert
					variant={
						connectionStatus === "connected"
							? "default"
							: connectionStatus === "failed"
							? "destructive"
							: "default"
					}
					className="max-w-[150px] sm:max-w-xs text-xs py-1 px-2"
				>
					<Terminal className="h-3 w-3" />
					<AlertTitle className="text-xs hidden sm:block">Status:</AlertTitle>
					<AlertDescription className="text-xs truncate">
						{connectionStatus}
					</AlertDescription>
				</Alert>
			</header>

			{/* Main Content Area */}
			{/* Stacks vertically on small screens, row on medium and up */}
			<main className="flex-grow flex flex-col md:flex-row overflow-hidden">
				{/* Video Area (Takes up most space) */}
				<div className="flex-grow flex flex-col items-center justify-center relative p-2 sm:p-4 bg-muted/40 min-h-0 md:min-h-full">
					{/* Remote Video (Main View) */}
					<VideoPlayer
						stream={remoteStream}
						isLocal={false}
						className="w-full h-full max-w-full max-h-full object-contain" // Fill area, maintain aspect ratio
					/>

					{/* Local Video (Self View Overlay - smaller on mobile) */}
					<div className="absolute top-2 right-2 sm:top-4 sm:right-4 w-24 h-auto sm:w-32 md:w-40 lg:w-48 z-10 rounded-md overflow-hidden shadow-lg border border-border">
						<VideoPlayer
							stream={localStream}
							isLocal={true}
							isScreen={isScreenSharing}
							muted={true}
							className="aspect-video" // Maintain aspect ratio for self-view
						/>
					</div>

					{/* Call Controls (Bottom Center) */}
					<footer className="absolute bottom-2 sm:bottom-4 left-1/2 transform -translate-x-1/2 z-20">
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

				{/* Chat & Signaling Area (Right Sidebar on md+, Bottom section on sm) */}
				{/* Takes fixed width on md+, full width and limited height on sm */}
				<aside className="w-full md:w-80 border-t md:border-t-0 md:border-l flex flex-col bg-card shrink-0 h-1/3 md:h-full overflow-y-auto">
					{/* Chat Interface (Takes available space) */}
					<ChatInterface
						messages={chatMessages}
						onSendMessage={sendMessage}
						disabled={!isCallActive}
						className="flex-grow min-h-0"
					/>{" "}
					{/* Ensure chat grows and scrolls */}
					{/* Signaling UI (Accordion) */}
					<Accordion type="single" collapsible className="w-full border-t p-2">
						<AccordionItem value="signaling">
							<AccordionTrigger className="text-sm px-2 py-1 hover:no-underline">
								<Settings className="h-4 w-4 mr-2" /> Manual Signaling (Dev)
							</AccordionTrigger>
							<AccordionContent className="px-2 space-y-3 pt-2 text-xs">
								{" "}
								{/* Ensure text is small */}
								{/* Offer Area */}
								<div>
									<Label htmlFor="offerSdp" className="text-xs">
										Offer SDP (Copy & Send)
									</Label>
									<Textarea
										id="offerSdp"
										value={localOfferSdpString}
										readOnly
										rows={3}
										placeholder="Generated Offer SDP..."
										className="text-xs"
									/>
									{/* <p className="text-xs text-muted-foreground mt-1">Copy this and send to Peer B.</p> */}
								</div>
								<div>
									<Label htmlFor="remoteOfferSdp" className="text-xs">
										Remote Offer SDP (Paste)
									</Label>
									<Textarea
										id="remoteOfferSdp"
										value={remoteOfferSdp}
										onChange={(e) => setRemoteOfferSdp(e.target.value)}
										rows={3}
										placeholder="Paste Offer SDP from other peer..."
										className="text-xs"
									/>
									<Button
										onClick={handleReceiveOffer}
										disabled={
											isCallActive ||
											isCalling ||
											!remoteOfferSdp ||
											!!localOfferSdpString
										}
										size="sm"
										className="mt-1 text-xs w-full"
									>
										Receive Offer & Answer
									</Button>
								</div>
								{/* Answer Area */}
								<div>
									<Label htmlFor="answerSdp" className="text-xs">
										Answer SDP (Copy & Send)
									</Label>
									<Textarea
										id="answerSdp"
										value={localAnswerSdpString}
										readOnly
										rows={3}
										placeholder="Generated Answer SDP..."
										className="text-xs"
									/>
									{/* <p className="text-xs text-muted-foreground mt-1">Copy this and send back to Peer A.</p> */}
								</div>
								<div>
									<Label htmlFor="remoteAnswerSdp" className="text-xs">
										Remote Answer SDP (Paste)
									</Label>
									<Textarea
										id="remoteAnswerSdp"
										value={remoteAnswerSdp}
										onChange={(e) => setRemoteAnswerSdp(e.target.value)}
										rows={3}
										placeholder="Paste Answer SDP from other peer..."
										className="text-xs"
									/>
									<Button
										onClick={handleReceiveAnswer}
										disabled={
											isCallActive ||
											!isCalling ||
											!remoteAnswerSdp ||
											!!localAnswerSdpString
										}
										size="sm"
										className="mt-1 text-xs w-full"
									>
										Receive Answer
									</Button>
								</div>
								{/* ICE Candidate Area */}
								<div>
									<Label htmlFor="iceCandidateSdp" className="text-xs">
										Remote ICE Candidates (Paste JSON)
									</Label>
									<Textarea
										id="iceCandidateSdp"
										value={remoteIceCandidateSdp}
										onChange={(e) => setRemoteIceCandidateSdp(e.target.value)}
										rows={3}
										placeholder="Paste candidate(s) JSON..."
										className="text-xs"
									/>
									<Button
										onClick={handleReceiveIceCandidate}
										disabled={
											!remoteIceCandidateSdp ||
											connectionStatus === "connected" ||
											connectionStatus === "closed"
										}
										size="sm"
										className="mt-1 text-xs w-full"
									>
										Add Candidate(s)
									</Button>
								</div>
							</AccordionContent>
						</AccordionItem>
					</Accordion>
				</aside>
			</main>
		</div>
	);
}
