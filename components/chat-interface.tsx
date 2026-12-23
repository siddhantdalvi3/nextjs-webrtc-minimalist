"use client";

import { Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChatMessage } from "@/lib/room-client";
import { MAX_CHAT_LENGTH } from "@/lib/signaling";
import { cn, guestName } from "@/lib/utils";

interface ChatInterfaceProps {
	messages: ChatMessage[];
	onSend: (text: string) => void;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export default function ChatInterface({ messages, onSend }: ChatInterfaceProps) {
	const [draft, setDraft] = useState("");
	const listRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
	}, [messages]);

	return (
		<section aria-label="Chat" className="flex h-full flex-col">
			<div ref={listRef} role="log" className="min-h-0 grow space-y-3 overflow-y-auto p-3">
				{messages.length === 0 && (
					<p className="py-4 text-center text-sm text-muted-foreground">No messages yet.</p>
				)}
				{messages.map((message) => (
					<div
						key={message.id}
						className={cn(
							"w-fit max-w-[85%] rounded-lg px-3 py-1.5 text-sm",
							message.own ? "ml-auto bg-primary text-primary-foreground" : "bg-secondary",
						)}
					>
						<p className="text-xs opacity-70">
							{message.own ? "You" : guestName(message.peerId)},{" "}
							{timeFormat.format(message.timestamp)}
						</p>
						<p className="whitespace-pre-wrap break-words">{message.text}</p>
					</div>
				))}
			</div>
			<form
				className="flex gap-2 border-t p-3"
				onSubmit={(event) => {
					event.preventDefault();
					if (!draft.trim()) return;
					onSend(draft);
					setDraft("");
				}}
			>
				<Input
					placeholder="Send a message"
					aria-label="Message"
					value={draft}
					maxLength={MAX_CHAT_LENGTH}
					onChange={(event) => setDraft(event.target.value)}
				/>
				<Button type="submit" size="icon" aria-label="Send" disabled={!draft.trim()}>
					<Send />
				</Button>
			</form>
		</section>
	);
}
