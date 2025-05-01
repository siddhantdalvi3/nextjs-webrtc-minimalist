"use client"; // This page needs client-side interaction for WebRTC

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useWebRTC } from "@/hooks/use-webrtc";
import VideoPlayer from "@/components/video-player";
import ChatInterface from "@/components/chat-interface";
import CallControls from "@/components/call-controls";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Input } from "@/components/ui/input"; // For room ID input
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { LogIn, LogOut } from "lucide-react"; // Icons for join/leave room

// --- Component ---

export default function Home() {
	const { toast } = useToast();
	const {
		socket,
		socketId,
		roomId, // Current room ID from the hook
		localStream,
		remoteStreams, // Now an array of remote streams
		isCallActive, // Indicates socket connection status primarily
		isScreenSharing,
		chatMessages,
		connectionStatus, // Represents peer connection state (simplified)
		getMedia,
		stopMedia,
		// createOffer, handleOffer, handleAnswer, handleIceCandidate, // No longer needed externally
		joinRoom, // Function to join a room
		handleHangUp,
		toggleScreenSharing,
		sendMessage,
	} = useWebRTC();

	// State for basic media controls (mute/video enable)
	const [isMuted, setIsMuted] = useState(false);
	const [isVideoEnabled, setIsVideoEnabled] = useState(true);
	const [roomInput, setRoomInput] = useState("general-room"); // Default room input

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

	// Function to initialize media (called when joining/starting)
	const initializeMedia = async () => {
		const stream = await getMedia();
		if (stream) {
			setIsVideoEnabled(true); // Assume video starts enabled
			setIsMuted(false); // Assume audio starts unmuted
		} else {
			toast({
				title: "Media Failed",
				description: "Could not start without media access.",
				variant: "destructive",
			});
		}
		return !!stream; // Return success status
	};

	// Handler for joining a room
	const handleJoinRoom = async () => {
		if (!roomInput.trim()) {
			toast({
				title: "Invalid Room ID",
				description: "Please enter a room ID.",
				variant: "destructive",
			});
			return;
		}
		const mediaReady = await initializeMedia();
		if (mediaReady && joinRoom) {
			joinRoom(roomInput.trim());
			// Note: Connection to peers is handled within the hook via signaling
		} else if (!mediaReady) {
			toast({
				title: "Join Failed",
				description: "Cannot join room without media access.",
				variant: "destructive",
			});
		}
	};

	// Handler for leaving the room (which triggers handleHangUp)
	const handleLeaveRoom = () => {
		if (handleHangUp) {
			handleHangUp(); // This closes connections and stops media
			// Room state is cleared within the hook on socket disconnect/hangup
		}
	};

	// Effect to initialize media when the component mounts and socket connects
	useEffect(() => {
		if (socket?.connected && !localStream) {
			console.log("Socket connected, initializing media...");
			initializeMedia();
		}
		// Clean up media on component unmount if socket wasn't handled by hook cleanup
		// return () => {
		//    if (!socket?.connected && localStream) { // Only if hook didn't clean up
		//       stopMedia();
		//    }
		// };
	}, [socket?.connected, localStream, initializeMedia, stopMedia]);

	return (
		<div className="h-screen w-screen flex flex-col bg-background text-foreground">
			{/* Header */}
			<header className="flex items-center justify-between p-2 sm:p-3 border-b shrink-0">
				<h1 className="text-lg sm:text-xl font-semibold text-primary">
					PeerLink
				</h1>
				{/* Room Input and Join/Leave Button */}
				<div className="flex items-center gap-2">
					{roomId ? (
						<div className="flex items-center gap-2">
							<span className="text-sm text-muted-foreground hidden sm:inline">
								Room:
							</span>
							<span className="text-sm font-medium mr-2">{roomId}</span>
							<Button onClick={handleLeaveRoom} variant="destructive" size="sm">
								<LogOut className="h-4 w-4 mr-1 sm:mr-2" /> Leave
							</Button>
						</div>
					) : (
						<>
							<Input
								type="text"
								placeholder="Enter Room ID"
								value={roomInput}
								onChange={(e) => setRoomInput(e.target.value)}
								className="h-9 text-sm w-32 sm:w-40"
								disabled={!!roomId || !isCallActive} // Disable if in room or socket not connected
							/>
							<Button
								onClick={handleJoinRoom}
								size="sm"
								disabled={!isCallActive || !roomInput.trim()}
							>
								<LogIn className="h-4 w-4 mr-1 sm:mr-2" /> Join Room
							</Button>
						</>
					)}
				</div>
				{/* Connection Status Alert */}
				<Alert
					variant={
						connectionStatus === "connected"
							? "default"
							: connectionStatus === "failed"
							? "destructive"
							: "default"
					}
					className="max-w-[120px] sm:max-w-[150px] text-xs py-1 px-2"
				>
					{/* <Terminal className="h-3 w-3" /> */}
					<AlertTitle className="text-xs sr-only">Status:</AlertTitle>
					<AlertDescription className="text-xs truncate">
						Peers: {connectionStatus}
					</AlertDescription>
				</Alert>
			</header>

			{/* Main Content Area */}
			<main className="flex-grow flex flex-col md:flex-row overflow-hidden">
				{/* Video Grid Area */}
				<div className="flex-grow flex flex-col items-center justify-center relative p-2 sm:p-4 bg-muted/40 min-h-0 md:min-h-full">
					{/* Dynamic Video Grid */}
					<div
						className={`grid gap-2 sm:gap-4 w-full h-full ${
							remoteStreams.length === 0
								? "grid-cols-1 grid-rows-1" // Only local video
								: remoteStreams.length === 1
								? "grid-cols-1 grid-rows-1" // Local PIP over single remote
								: remoteStreams.length === 2
								? "grid-cols-2 grid-rows-1" // Local + 2 remotes
								: remoteStreams.length === 3
								? "grid-cols-2 grid-rows-2" // Local + 3 remotes (common layout)
								: remoteStreams.length <= 5
								? "grid-cols-3 grid-rows-2" // Up to 6 total
								: "grid-cols-3 grid-rows-3" // Up to 9 total
						} place-items-center overflow-hidden`}
					>
						{/* Local Video (Always present, position might change) */}
						<div
							className={`relative w-full h-full rounded-md overflow-hidden shadow-lg border border-border ${
								remoteStreams.length === 1
									? "absolute top-2 right-2 sm:top-4 sm:right-4 w-24 h-auto sm:w-32 md:w-40 lg:w-48 z-10 aspect-video" // PIP mode
									: "aspect-video" // Grid mode
							}`}
						>
							<VideoPlayer
								stream={localStream}
								isLocal={true}
								isScreen={isScreenSharing}
								muted={true}
								className="w-full h-full"
							/>
						</div>

						{/* Remote Videos */}
						{remoteStreams.map((stream, index) => (
							<div
								key={stream.id || `remote-${index}`}
								className="relative w-full h-full aspect-video rounded-md overflow-hidden shadow-lg border border-border"
							>
								<VideoPlayer
									stream={stream}
									isLocal={false}
									className="w-full h-full"
								/>
							</div>
						))}
						{/* Placeholder if only local video is shown in grid mode */}
						{remoteStreams.length === 0 && (
							<div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
								Waiting for others...
							</div>
						)}
					</div>

					{/* Call Controls (Bottom Center) - Show when socket is active */}
					{isCallActive && (
						<footer className="absolute bottom-2 sm:bottom-4 left-1/2 transform -translate-x-1/2 z-20">
							<CallControls
								isCallActive={!!roomId && connectionStatus === "connected"} // Active if in room and connected to peers
								isCalling={false} // 'isCalling' concept less relevant with auto-connect
								isMuted={isMuted}
								isVideoEnabled={isVideoEnabled}
								isScreenSharing={isScreenSharing}
								onStartCall={() => {}} // Start call implicitly handled by joining room
								onHangUp={handleLeaveRoom} // Hangup means leaving the room
								onToggleMute={toggleMute}
								onToggleVideo={toggleVideo}
								onToggleScreenShare={toggleScreenSharing}
								disableStartCall={true} // Disable explicit start button
								mediaActive={!!localStream} // Enable controls if media is active
							/>
						</footer>
					)}
				</div>

				{/* Chat Area (Right Sidebar) */}
				<aside className="w-full md:w-80 border-t md:border-t-0 md:border-l flex flex-col bg-card shrink-0 h-1/3 md:h-full overflow-y-auto">
					<ChatInterface
						messages={chatMessages}
						onSendMessage={sendMessage}
						// Disabled if not in a room or no peers connected? Or just if socket is down?
						// Let's disable if not in a room OR connection state isn't 'connected'
						disabled={!roomId || connectionStatus !== "connected"}
						className="flex-grow min-h-0"
					/>
					{/* Removed Manual Signaling UI */}
				</aside>
			</main>
		</div>
	);
}
