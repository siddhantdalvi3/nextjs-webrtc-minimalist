"use client";

import type { FC } from "react";
import { Button } from "@/components/ui/button";
import {
	Phone,
	Mic,
	MicOff,
	Video,
	VideoOff,
	ScreenShare,
	ScreenShareOff,
	PhoneOff,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface CallControlsProps {
	isCallActive: boolean;
	isCalling: boolean;
	isMuted: boolean;
	isVideoEnabled: boolean;
	isScreenSharing: boolean;
	onStartCall: () => void;
	onHangUp: () => void;
	onToggleMute: () => void;
	onToggleVideo: () => void;
	onToggleScreenShare: () => void;
}

const CallControls: FC<CallControlsProps> = ({
	isCallActive,
	isCalling,
	isMuted,
	isVideoEnabled,
	isScreenSharing,
	onStartCall,
	onHangUp,
	onToggleMute,
	onToggleVideo,
	onToggleScreenShare,
}) => {
	// Adjust size for smaller screens
	const baseButtonClasses =
		"rounded-full w-10 h-10 sm:w-12 sm:h-12 p-0 flex items-center justify-center shadow-md";
	const iconClasses = "h-4 w-4 sm:h-5 sm:w-5"; // Smaller icons on mobile

	// Determine if any media is potentially active (for enabling/disabling controls)
	const mediaPossiblyActive = isCallActive || isCalling || !!onStartCall; // Enable controls if start call function exists

	return (
		<div className="flex justify-center items-center gap-2 sm:gap-4 p-2 sm:p-3 bg-card/80 backdrop-blur-sm rounded-full shadow-lg">
			{/* Mute/Unmute Button */}
			<Button
				variant={isMuted ? "destructive" : "secondary"} // Red when muted
				className={cn(
					baseButtonClasses,
					!mediaPossiblyActive && "opacity-50 cursor-not-allowed"
				)}
				onClick={onToggleMute}
				disabled={!mediaPossiblyActive}
				aria-label={isMuted ? "Unmute Microphone" : "Mute Microphone"}
			>
				{isMuted ? (
					<MicOff className={iconClasses} />
				) : (
					<Mic className={iconClasses} />
				)}
			</Button>

			{/* Video On/Off Button */}
			<Button
				variant={!isVideoEnabled ? "destructive" : "secondary"} // Red when video off
				className={cn(
					baseButtonClasses,
					(!mediaPossiblyActive || isScreenSharing) &&
						"opacity-50 cursor-not-allowed" // Disable if no call OR if screen sharing
				)}
				onClick={onToggleVideo}
				disabled={!mediaPossiblyActive || isScreenSharing}
				aria-label={isVideoEnabled ? "Turn Camera Off" : "Turn Camera On"}
			>
				{isVideoEnabled ? (
					<Video className={iconClasses} />
				) : (
					<VideoOff className={iconClasses} />
				)}
			</Button>

			{/* Screen Share Button */}
			<Button
				variant={isScreenSharing ? "default" : "secondary"} // Primary color when active
				className={cn(
					baseButtonClasses,
					!isCallActive && "opacity-50 cursor-not-allowed" // Disable if call not active
				)}
				onClick={onToggleScreenShare}
				disabled={!isCallActive}
				aria-label={isScreenSharing ? "Stop Sharing Screen" : "Share Screen"}
			>
				{isScreenSharing ? (
					<ScreenShareOff className={iconClasses} />
				) : (
					<ScreenShare className={iconClasses} />
				)}
			</Button>

			{/* Start/End Call Button */}
			{!isCallActive && !isCalling ? (
				<Button
					variant="default" // Use default (usually primary) for starting
					className={cn(
						baseButtonClasses,
						"bg-green-600 hover:bg-green-700 text-white"
					)} // Green start button
					onClick={onStartCall}
					aria-label="Start Call"
				>
					<Phone className={iconClasses} />
				</Button>
			) : (
				<Button
					variant="destructive" // Always red for ending/canceling
					className={cn(baseButtonClasses)}
					onClick={onHangUp}
					// disabled={isCalling && !isCallActive} // Allow canceling even if only 'calling'
					aria-label={
						isCalling && !isCallActive ? "Cancel Call" : "Hang Up Call"
					}
				>
					<PhoneOff className={iconClasses} />
				</Button>
			)}
		</div>
	);
};

export default CallControls;
