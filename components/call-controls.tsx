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
	const baseButtonClasses =
		"rounded-full w-12 h-12 p-0 flex items-center justify-center shadow-md"; // Circular and sized
	const iconClasses = "h-5 w-5"; // Consistent icon size

	// Determine if any media is potentially active (for enabling/disabling controls)
	const mediaPossiblyActive = isCallActive || isCalling;

	return (
		<div className="flex justify-center items-center gap-4 p-3 bg-card/80 backdrop-blur-sm rounded-full shadow-lg">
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
					className={cn(
						baseButtonClasses,
						isCalling && !isCallActive && "opacity-50 cursor-not-allowed" // Dim if only 'calling' but not connected yet
					)}
					onClick={onHangUp}
					disabled={isCalling && !isCallActive}
					aria-label={isCalling ? "Cancel Call" : "Hang Up Call"}
				>
					<PhoneOff className={iconClasses} />
				</Button>
			)}
		</div>
	);
};

export default CallControls;
