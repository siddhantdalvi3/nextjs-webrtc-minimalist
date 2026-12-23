"use client";

import { MicOff, User } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface VideoTileProps {
	label: string;
	stream: MediaStream | null;
	hasVideo?: boolean;
	micOff?: boolean;
	/** Do not play sound, for your own streams. */
	silent?: boolean;
	mirrored?: boolean;
}

export default function VideoTile({
	label,
	stream,
	hasVideo = true,
	micOff = false,
	silent = false,
	mirrored = false,
}: VideoTileProps) {
	const videoRef = useRef<HTMLVideoElement>(null);

	useEffect(() => {
		if (videoRef.current) videoRef.current.srcObject = stream;
	}, [stream]);

	return (
		<figure className="relative min-h-0 overflow-hidden rounded-lg bg-neutral-900 text-white">
			{/* Stays mounted without video, because it also plays the sound. */}
			<video
				ref={videoRef}
				autoPlay
				playsInline
				muted={silent}
				aria-label={label}
				className={cn(
					"h-full w-full object-contain",
					mirrored && "-scale-x-100",
					!hasVideo && "invisible",
				)}
			/>
			{!hasVideo && (
				<User className="absolute inset-0 m-auto size-16 opacity-40" aria-label="Camera off" />
			)}
			<figcaption className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs">
				{micOff && <MicOff className="size-3" aria-label="Microphone off" />}
				{label}
			</figcaption>
		</figure>
	);
}
