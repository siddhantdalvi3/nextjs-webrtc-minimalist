"use client"; // This page needs client-side interaction

import React, { useState, useEffect, useCallback } from "react";
import { useWebRTC } from "@/hooks/use-webrtc"; // Updated hook
import VideoPlayer from "@/components/video-player";
import ChatInterface from "@/components/chat-interface";
import CallControls from "@/components/call-controls";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { LogIn, LogOut, User } from "lucide-react"; // Icons

// --- Component ---
export default function Home() {
	const { toast } = useToast();
	const {
		socket,
		socketId,
		roomId,
		localStream,
		remoteStreams, // Now an object { peerId: MediaStream }
		isCallActive, // Based on socket connection mostly
		isScreenSharing,
		chatMessages,
		connectionStatus, // 'disconnected' | 'connecting' | 'connected' | 'failed'
		getMedia, // Renamed from initializeMedia in hook return
		stopMedia, // Renamed from handleHangUp in hook return
		joinRoom,
		handleHangUp, // Still exposed for direct call
		toggleScreenSharing,
		sendMessage,
		// Assuming hook exposes these if needed, otherwise manage locally
		toggleMute,
		toggleVideo,
		resumeConsumer, // If manual resume is needed
	} = useWebRTC();

	// Local UI state for controls
	const [isMuted, setIsMuted] = useState(false); // Manage UI state based on producer actions
	const [isVideoEnabled, setIsVideoEnabled] = useState(true);
	const [roomInput, setRoomInput] = useState("mediasoup-room"); // Default room input

	// --- Control Handlers ---
	const handleToggleMute = useCallback(() => {
		toggleMute(); // Call hook function
		setIsMuted((prev) => !prev); // Update local UI state
	}, [toggleMute]);

	const handleToggleVideo = useCallback(() => {
		if (isScreenSharing) {
			toast({
				title: "Action Disabled",
				description: "Cannot toggle camera while screen sharing.",
			});
			return; // Prevent toggling video if screen sharing
		}
		toggleVideo(); // Call hook function
		setIsVideoEnabled((prev) => !prev); // Update local UI state
	}, [toggleVideo, isScreenSharing, toast]);

	// --- Room Join/Leave ---
	const handleJoinRoom = async () => {
		if (!roomInput.trim()) {
			toast({
				title: "Invalid Room ID",
				description: "Please enter a room ID.",
				variant: "destructive",
			});
			return;
		}
		if (!socket || !socket.connected) {
			toast({
				title: "Not Connected",
				description: "Connect to the server first.",
				variant: "destructive",
			});
			return;
		}
		// Mediasoup hook `joinRoom` handles transport creation.
		// `getMedia` can be called after joining or before, hook handles producing.
		await joinRoom(roomInput.trim());
		// Get media if not already present after joining
		if (!localStream) {
			await getMedia();
		}
	};

	const handleLeaveRoom = () => {
		// Use the specific hangup/cleanup function from the hook
		handleHangUp();
		setIsMuted(false); // Reset local UI state on leave
		setIsVideoEnabled(true);
	};

	// Effect to attempt joining the default room automatically once socket is ready
	// Or initialize media first, then join. Let's join first.
	useEffect(() => {
		if (
			socket?.connected &&
			!roomId &&
			connectionStatus === "connected" &&
			roomInput
		) {
			console.log(
				"Socket connected, attempting to join default room:",
				roomInput
			);
			handleJoinRoom();
		}
		// Cleanup function using the hook's handleHangUp ref
		// This runs when the component unmounts
		// return () => {
		//    handleHangUp();
		// };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [socket?.connected, connectionStatus, roomId]); // Re-run if connection status changes or socket connects

	// --- Rendering Logic ---
	// Convert remoteStreams object to an array for mapping
	const remoteStreamEntries = Object.entries(remoteStreams);

	return (
		<div className="h-screen w-screen flex flex-col bg-background text-foreground">
			{/* Header */}
			<header className="flex items-center justify-between p-2 sm:p-3 border-b shrink-0">
				<h1 className="text-lg sm:text-xl font-semibold text-primary">
					PeerLink (Mediasoup)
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
								disabled={
									!!roomId || !isCallActive || connectionStatus === "connecting"
								}
							/>
							<Button
								onClick={handleJoinRoom}
								size="sm"
								disabled={
									!isCallActive ||
									!roomInput.trim() ||
									connectionStatus === "connecting"
								}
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
					className={`max-w-[120px] sm:max-w-[150px] text-xs py-1 px-2 ${
						connectionStatus === "connecting" ? "animate-pulse" : ""
					}`}
				>
					<AlertTitle className="text-xs sr-only">Status:</AlertTitle>
					<AlertDescription className="text-xs truncate">
						{connectionStatus === "connected" && roomId
							? `Room: Connected (${remoteStreamEntries.length + 1})`
							: connectionStatus === "connected"
							? "Server: Connected"
							: connectionStatus === "connecting"
							? "Connecting..."
							: connectionStatus === "failed"
							? "Failed"
							: "Disconnected"}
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
							remoteStreamEntries.length === 0
								? "grid-cols-1 grid-rows-1" // Only local
								: remoteStreamEntries.length === 1
								? "grid-cols-2 grid-rows-1" // Local + 1 remote
								: remoteStreamEntries.length === 2
								? "grid-cols-3 grid-rows-1" // Local + 2 remotes (adjust or keep grid-cols-2 grid-rows-2)
								: remoteStreamEntries.length === 3
								? "grid-cols-2 grid-rows-2" // Local + 3 remotes
								: remoteStreamEntries.length <= 8
								? `grid-cols-${Math.ceil(
										Math.sqrt(remoteStreamEntries.length + 1)
								  )}` // Dynamic grid up to 3x3 (9 total)
								: "grid-cols-3 grid-rows-3" // Max 9 shown
						} place-items-center overflow-hidden`}
					>
						{/* Local Video */}
						<div
							className={`relative w-full h-full rounded-md overflow-hidden shadow-lg border border-border aspect-video`}
						>
							<VideoPlayer
								stream={localStream}
								isLocal={true}
								isScreen={isScreenSharing}
								muted={true} // Always mute local preview
								className="w-full h-full"
							/>
						</div>

						{/* Remote Videos */}
						{remoteStreamEntries.map(([peerId, stream]) => (
							<div
								key={peerId}
								className="relative w-full h-full aspect-video rounded-md overflow-hidden shadow-lg border border-border"
							>
								<VideoPlayer
									stream={stream}
									isLocal={false}
									peerId={peerId} // Pass peerId for display name
									className="w-full h-full"
									// onClick={() => resumeConsumer(consumerId)} // Example: Resume on click if paused
								/>
							</div>
						))}

						{/* Placeholder if no streams yet */}
						{!localStream && remoteStreamEntries.length === 0 && (
							<div className="absolute inset-0 flex items-center justify-center text-muted-foreground flex-col">
								<User className="h-16 w-16 opacity-30 mb-2" />
								<span>
									{roomId ? "Waiting for streams..." : "Join a room to start"}
								</span>
							</div>
						)}
						{/* Placeholder if only local video is shown */}
						{localStream && remoteStreamEntries.length === 0 && (
							<div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
								Waiting for others...
							</div>
						)}
					</div>

					{/* Call Controls (Bottom Center) - Show only when in a room */}
					{roomId && (
						<footer className="absolute bottom-2 sm:bottom-4 left-1/2 transform -translate-x-1/2 z-20">
							<CallControls
								isCallActive={connectionStatus === "connected" && !!roomId}
								isCalling={false} // Not applicable
								isMuted={isMuted} // Use local UI state
								isVideoEnabled={isVideoEnabled} // Use local UI state
								isScreenSharing={isScreenSharing}
								onStartCall={() => {}} // Disabled
								onHangUp={handleLeaveRoom} // Use leave room function
								onToggleMute={handleToggleMute}
								onToggleVideo={handleToggleVideo}
								onToggleScreenShare={toggleScreenSharing}
								disableStartCall={true}
								mediaActive={!!localStream} // Controls enabled if local media exists
							/>
						</footer>
					)}
				</div>

				{/* Chat Area (Right Sidebar) */}
				<aside className="w-full md:w-80 border-t md:border-t-0 md:border-l flex flex-col bg-card shrink-0 h-1/3 md:h-full overflow-y-auto">
					<ChatInterface
						messages={chatMessages}
						onSendMessage={sendMessage}
						disabled={!roomId || connectionStatus !== "connected"} // Disable if not in a room or fully connected
						className="flex-grow min-h-0"
					/>
				</aside>
			</main>
		</div>
	);
}
