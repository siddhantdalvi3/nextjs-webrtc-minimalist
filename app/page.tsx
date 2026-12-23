"use client";

import { LogIn } from "lucide-react";
import { useState } from "react";
import CallControls from "@/components/call-controls";
import ChatInterface from "@/components/chat-interface";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import VideoTile from "@/components/video-tile";
import { useRoom } from "@/hooks/use-room";
import { guestName } from "@/lib/utils";
import { MAX_ROOM_ID_LENGTH } from "@/lib/signaling";

const STATUS_TEXT = {
	offline: "Connecting to the server…",
	ready: "Ready to join",
	joining: "Joining…",
	joined: "Connected",
};

export default function Home() {
	const { client, ...room } = useRoom();
	const [roomInput, setRoomInput] = useState("demo");

	if (room.status !== "joined") {
		return (
			<main className="flex min-h-dvh items-center justify-center p-4">
				<form
					className="w-full max-w-sm space-y-4 rounded-xl border bg-card p-6 shadow-sm"
					onSubmit={(event) => {
						event.preventDefault();
						void client.join(roomInput.trim());
					}}
				>
					<h1 className="text-xl font-semibold">Join a room</h1>
					<label className="block space-y-1.5 text-sm">
						<span>Room name</span>
						<Input
							value={roomInput}
							onChange={(event) => setRoomInput(event.target.value)}
							maxLength={MAX_ROOM_ID_LENGTH}
						/>
					</label>
					<Button
						type="submit"
						className="w-full"
						disabled={room.status !== "ready" || !roomInput.trim()}
					>
						<LogIn /> Join
					</Button>
					<p role="status" className="text-center text-sm text-muted-foreground">
						{STATUS_TEXT[room.status]}
					</p>
				</form>
			</main>
		);
	}

	const screens = room.peers.filter((peer) => peer.screen);
	const tileCount = 1 + room.peers.length + screens.length + (room.screen ? 1 : 0);
	const columns = Math.ceil(Math.sqrt(tileCount));

	return (
		<div className="flex h-dvh flex-col">
			<header className="flex items-center justify-between border-b px-4 py-2 text-sm">
				<h1 className="font-semibold">{room.roomId}</h1>
				<span role="status" className="text-muted-foreground">
					{room.peers.length + 1} in the room
				</span>
			</header>

			<div className="flex min-h-0 grow flex-col md:flex-row">
				<main className="flex min-h-0 min-w-0 grow flex-col gap-3 bg-muted p-3">
					<div
						className="grid min-h-0 grow auto-rows-fr gap-3"
						style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
					>
						{room.screen && <VideoTile label="Your screen" stream={room.screen} silent />}
						{screens.map((peer) => (
							<VideoTile
								key={`${peer.id}-screen`}
								label={`${guestName(peer.id)}’s screen`}
								stream={peer.screen}
								silent
							/>
						))}
						<VideoTile
							label="You"
							stream={room.camera}
							hasVideo={room.cameraOn}
							micOff={!room.micOn}
							silent
							mirrored
						/>
						{room.peers.map((peer) => (
							<VideoTile
								key={peer.id}
								label={guestName(peer.id)}
								stream={peer.stream}
								hasVideo={peer.hasVideo}
								micOff={peer.muted}
							/>
						))}
					</div>
					<CallControls
						hasMic={room.hasMic}
						hasCamera={!!room.camera}
						micOn={room.micOn}
						cameraOn={room.cameraOn}
						sharingScreen={!!room.screen}
						onToggleMic={client.toggleMic}
						onToggleCamera={client.toggleCamera}
						onToggleScreen={client.toggleScreen}
						onLeave={() => client.leave()}
					/>
				</main>
				<aside className="h-1/3 shrink-0 border-t bg-card md:h-auto md:w-80 md:border-l md:border-t-0">
					<ChatInterface messages={room.messages} onSend={client.sendMessage} />
				</aside>
			</div>
		</div>
	);
}
