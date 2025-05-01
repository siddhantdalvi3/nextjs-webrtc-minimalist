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

interface CallControlsProps {
	isCallActive: boolean;
	isCalling: boolean;
	isMuted: boolean; // You'll need state for this in the parent
	isVideoEnabled: boolean; // You'll need state for this in the parent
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
	return (
		<div className="flex justify-center items-center gap-3 p-4 bg-card rounded-lg shadow-md">
			{/* Mute/Unmute Button */}
			<Button
				variant="outline"
				size="icon"
				onClick={onToggleMute}
				disabled={!isCallActive && !isCalling && !isVideoEnabled} // Disable if no call/media active
				aria-label={isMuted ? "Unmute Microphone" : "Mute Microphone"}
			>
				{isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
			</Button>

			{/* Video On/Off Button */}
			<Button
				variant="outline"
				size="icon"
				onClick={onToggleVideo}
				disabled={!isCallActive && !isCalling && !isScreenSharing} // Disable if no call/media active unless screen sharing
				aria-label={isVideoEnabled ? "Turn Camera Off" : "Turn Camera On"}
			>
				{isVideoEnabled ? (
					<Video className="h-5 w-5" />
				) : (
					<VideoOff className="h-5 w-5" />
				)}
			</Button>

			{/* Screen Share Button */}
			<Button
				variant="outline"
				size="icon"
				onClick={onToggleScreenShare}
				disabled={!isCallActive} // Can only screen share during an active call
				aria-label={isScreenSharing ? "Stop Sharing Screen" : "Share Screen"}
			>
				{isScreenSharing ? (
					<ScreenShareOff className="h-5 w-5" />
				) : (
					<ScreenShare className="h-5 w-5" />
				)}
			</Button>

			{/* Start/End Call Button */}
			{!isCallActive && !isCalling ? (
				<Button
					variant="default" // Use default (primary/black) for starting
					size="lg"
					className="bg-primary hover:bg-primary/90 text-primary-foreground"
					onClick={onStartCall}
					aria-label="Start Call"
				>
					<Phone className="mr-2 h-5 w-5" /> Start Call
				</Button>
			) : (
				<Button
					variant="destructive" // Use destructive (red) for ending
					size="lg"
					onClick={onHangUp}
					disabled={isCalling && !isCallActive} // Disable hangup if only 'calling' but not connected yet
					aria-label="Hang Up Call"
				>
					<PhoneOff className="mr-2 h-5 w-5" />{" "}
					{isCalling ? "Cancel Call" : "Hang Up"}
				</Button>
			)}
		</div>
	);
};

export default CallControls;
