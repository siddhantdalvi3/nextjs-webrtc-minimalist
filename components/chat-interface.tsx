"use client";

import type { FC } from "react";
import React, { useState, useRef, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Send } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils"; // Import cn

interface ChatMessage {
	id: string;
	sender: "local" | "remote";
	text: string;
	timestamp: number;
}

interface ChatInterfaceProps {
	messages: ChatMessage[];
	onSendMessage: (message: string) => void;
	disabled?: boolean; // Add disabled prop
	className?: string; // Allow passing className
}

const ChatInterface: FC<ChatInterfaceProps> = ({
	messages,
	onSendMessage,
	disabled = false,
	className,
}) => {
	const [newMessage, setNewMessage] = useState("");
	const scrollAreaRef = useRef<HTMLDivElement>(null);

	const handleSend = () => {
		if (newMessage.trim() && !disabled) {
			onSendMessage(newMessage);
			setNewMessage("");
		}
	};

	const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault(); // Prevent newline in input
			handleSend();
		}
	};

	// Scroll to bottom when messages change
	useEffect(() => {
		if (scrollAreaRef.current) {
			const viewport = scrollAreaRef.current.querySelector(
				"[data-radix-scroll-area-viewport]"
			) as HTMLElement | null;
			if (viewport) {
				viewport.scrollTop = viewport.scrollHeight;
			} else {
				// Fallback if specific viewport selector doesn't work
				scrollAreaRef.current.scrollTop = scrollAreaRef.current.scrollHeight;
			}
		}
	}, [messages]);

	return (
		// Remove Card structure, use passed className, set flex-col and h-full
		<div className={cn("flex flex-col h-full", className)}>
			<h3 className="text-lg font-semibold p-3 border-b text-center">Chat</h3>
			<ScrollArea className="flex-grow p-3" ref={scrollAreaRef}>
				<div className="space-y-3">
					{messages.length === 0 && !disabled && (
						<p className="text-muted-foreground text-center text-sm py-4">
							No messages yet.
						</p>
					)}
					{messages.length === 0 && disabled && (
						<p className="text-muted-foreground text-center text-sm py-4">
							Chat unavailable.
						</p>
					)}
					{messages.map((msg) => (
						<div
							key={msg.id}
							className={`flex ${
								msg.sender === "local" ? "justify-end" : "justify-start"
							}`}
						>
							<div
								className={`max-w-[80%] rounded-lg px-3 py-1.5 text-sm shadow-sm ${
									msg.sender === "local"
										? "bg-primary text-primary-foreground"
										: "bg-secondary text-secondary-foreground"
								}`}
							>
								<p>{msg.text}</p>
								<span className="text-xs opacity-70 block text-right mt-0.5">
									{format(new Date(msg.timestamp), "HH:mm")}
								</span>
							</div>
						</div>
					))}
				</div>
			</ScrollArea>
			<div className="p-3 border-t flex items-center gap-2 bg-background">
				<Input
					placeholder={disabled ? "Chat disabled" : "Send a message..."}
					value={newMessage}
					onChange={(e) => setNewMessage(e.target.value)}
					onKeyDown={handleKeyDown}
					disabled={disabled}
					aria-label="Chat message input"
					className="h-9 text-sm" // Slightly smaller input
				/>
				<Button
					onClick={handleSend}
					disabled={disabled || !newMessage.trim()}
					size="icon"
					aria-label="Send chat message"
					className="h-9 w-9"
				>
					<Send className="h-4 w-4" />
				</Button>
			</div>
		</div>
	);
};

export default ChatInterface;
