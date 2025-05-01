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
}

const VideoPlayer: FC<VideoPlayerProps> = ({
	stream,
	isLocal,
	isScreen = false,
	muted = false,
	className,
}) => {
	const videoRef = useRef<HTMLVideoElement>(null);

	useEffect(() => {
		if (videoRef.current && stream) {
			videoRef.current.srcObject = stream;
			// Autoplay might require user interaction or specific browser policies
			videoRef.current.play().catch((error) => {
				console.warn("Video autoplay prevented:", error);
				// You might want to show a play button or prompt the user
			});
		} else if (videoRef.current) {
			videoRef.current.srcObject = null; // Clear stream if null
		}
	}, [stream]);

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
				aria-label={`${isLocal ? "Local" : "Remote"} ${
					isScreen ? "screen share" : "video"
				} feed`}
			/>
			{/* Placeholder/Indicator */}
			{!stream && (
				<div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground p-4 text-center">
					{isScreen ? (
						<Monitor className="h-12 w-12 sm:h-16 sm:w-16 opacity-40" />
					) : (
						<User className="h-12 w-12 sm:h-16 sm:w-16 opacity-40" />
					)}
					<span className="mt-2 text-xs sm:text-sm">
						{isLocal ? "Your " : "Remote "} {isScreen ? "Screen" : "Video"} Feed
					</span>
				</div>
			)}
			{/* Label (Adjust size and position) */}
			<div className="absolute bottom-1 left-1 sm:bottom-2 sm:left-2 bg-black/60 text-white text-[10px] sm:text-xs px-1 sm:px-1.5 py-0.5 rounded">
				{isLocal ? "You" : "Remote"} {isScreen ? "(Screen)" : ""}
			</div>
		</div>
	);
};

export default VideoPlayer;
