"use client";

import type { FC } from "react";
import React, { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { User, Monitor } from "lucide-react"; // Icons for local/remote/screen

interface VideoPlayerProps {
	stream: MediaStream | null;
	isLocal: boolean;
	isScreen?: boolean; // Optional prop to indicate screen share
	muted?: boolean; // Propagate muted attribute
	className?: string;
	peerId?: string; // Optional peer ID for remote streams
}

const VideoPlayer: FC<VideoPlayerProps> = ({
	stream,
	isLocal,
	isScreen = false,
	muted = false,
	className,
	peerId,
}) => {
	const videoRef = useRef<HTMLVideoElement>(null);

	useEffect(() => {
		if (videoRef.current && stream) {
			if (videoRef.current.srcObject !== stream) {
				console.log(
					`Assigning stream ${stream.id} to video element (isLocal: ${isLocal}, peerId: ${peerId})`
				);
				videoRef.current.srcObject = stream;
				videoRef.current.play().catch((error) => {
					console.warn("Video autoplay prevented:", error);
				});
			}
		} else if (videoRef.current) {
			if (videoRef.current.srcObject !== null) {
				console.log(
					`Clearing stream from video element (isLocal: ${isLocal}, peerId: ${peerId})`
				);
				videoRef.current.srcObject = null; // Clear stream if null or changed
			}
		}
	}, [stream, isLocal, peerId]); // Depend on stream, isLocal, peerId

	const getDisplayName = () => {
		if (isLocal) return isScreen ? "You (Screen)" : "You";
		if (peerId)
			return `${peerId.substring(0, 6)}... ${isScreen ? "(Screen)" : ""}`;
		return `Remote ${isScreen ? "(Screen)" : ""}`;
	};

	return (
		// Ensure relative positioning and background
		<div
			className={cn(
				"relative w-full h-full overflow-hidden bg-black",
				className
			)}
		>
			<video
				ref={videoRef}
				autoPlay
				playsInline // Important for mobile browsers
				muted={muted} // Mute based on prop (usually true for local stream)
				className="h-full w-full object-contain" // Use object-contain generally
				// Apply object-cover specifically for the local preview if not screen sharing
				style={isLocal && !isScreen ? { objectFit: "cover" } : {}}
				aria-label={`${getDisplayName()} video feed`}
			/>
			{/* Placeholder/Indicator */}
			{!stream && (
				<div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground p-4 text-center">
					{isScreen ? (
						<Monitor className="h-12 w-12 sm:h-16 sm:w-16 opacity-40" />
					) : (
						<User className="h-12 w-12 sm:h-16 sm:w-16 opacity-40" />
					)}
					<span className="mt-2 text-xs sm:text-sm">{getDisplayName()}</span>
					<span className="mt-1 text-[10px] sm:text-xs opacity-60">
						No Signal
					</span>
				</div>
			)}
			{/* Label (Adjust size and position) */}
			<div className="absolute bottom-1 left-1 sm:bottom-2 sm:left-2 bg-black/60 text-white text-[10px] sm:text-xs px-1 sm:px-1.5 py-0.5 rounded">
				{getDisplayName()}
			</div>
		</div>
	);
};

export default VideoPlayer;
