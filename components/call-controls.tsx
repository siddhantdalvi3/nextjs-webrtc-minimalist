"use client";

import {
	Mic,
	MicOff,
	PhoneOff,
	ScreenShare,
	ScreenShareOff,
	Video,
	VideoOff,
	type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface CallControlsProps {
	hasMic: boolean;
	hasCamera: boolean;
	micOn: boolean;
	cameraOn: boolean;
	sharingScreen: boolean;
	onToggleMic: () => void;
	onToggleCamera: () => void;
	onToggleScreen: () => void;
	onLeave: () => void;
}

interface ControlProps {
	label: string;
	icon: LucideIcon;
	onClick: () => void;
	variant?: "secondary" | "destructive" | "default";
	disabled?: boolean;
}

function Control({ label, icon: Icon, variant = "secondary", ...props }: ControlProps) {
	return (
		<Button
			{...props}
			variant={variant}
			size="icon"
			className="size-11 rounded-full"
			aria-label={label}
			title={label}
		>
			<Icon className="size-5" />
		</Button>
	);
}

export default function CallControls(props: CallControlsProps) {
	return (
		<div className="flex justify-center gap-3">
			<Control
				label={props.micOn ? "Mute microphone" : "Unmute microphone"}
				icon={props.micOn ? Mic : MicOff}
				onClick={props.onToggleMic}
				disabled={!props.hasMic}
			/>
			<Control
				label={props.cameraOn ? "Turn camera off" : "Turn camera on"}
				icon={props.cameraOn ? Video : VideoOff}
				onClick={props.onToggleCamera}
				disabled={!props.hasCamera}
			/>
			<Control
				label={props.sharingScreen ? "Stop sharing screen" : "Share screen"}
				icon={props.sharingScreen ? ScreenShareOff : ScreenShare}
				variant={props.sharingScreen ? "default" : "secondary"}
				onClick={props.onToggleScreen}
			/>
			<Control
				label="Leave room"
				icon={PhoneOff}
				variant="destructive"
				onClick={props.onLeave}
			/>
		</div>
	);
}
