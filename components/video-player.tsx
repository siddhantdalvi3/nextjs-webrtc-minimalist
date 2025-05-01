"use client";

import type { FC } from "react";
import React, { useEffect, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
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
		<Card
			className={cn(
				"overflow-hidden relative aspect-video bg-muted",
				className
			)}
		>
			<CardContent className="p-0 h-full w-full">
				<video
					ref={videoRef}
					autoPlay
					playsInline // Important for mobile browsers
					muted={muted} // Mute based on prop (usually true for local stream)
					className="h-full w-full object-cover" // Ensure video fills the container
					aria-label={`${isLocal ? "Local" : "Remote"} ${
						isScreen ? "screen share" : "video"
					} feed`}
				/>
				{/* Placeholder/Indicator */}
				{!stream && (
					<div className="absolute inset-0 flex items-center justify-center bg-black/50 text-background">
						{isScreen ? (
							<Monitor className="h-12 w-12 opacity-50" />
						) : (
							<User className="h-12 w-12 opacity-50" />
						)}
						<span className="ml-2 text-sm">
							{isLocal ? "Your " : "Remote "} {isScreen ? "Screen" : "Video"}
						</span>
					</div>
				)}
				{/* Label */}
				<div className="absolute bottom-2 left-2 bg-black/50 text-white text-xs px-2 py-1 rounded">
					{isLocal ? "You" : "Remote"} {isScreen ? "(Screen)" : ""}
				</div>
			</CardContent>
		</Card>
	);
};

export default VideoPlayer;
