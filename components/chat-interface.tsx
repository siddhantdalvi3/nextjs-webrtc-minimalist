"use client";

import type { FC } from "react";
import React, { useState, useRef, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Send } from "lucide-react";
import { format } from "date-fns";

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
}

const ChatInterface: FC<ChatInterfaceProps> = ({
	messages,
	onSendMessage,
	disabled = false,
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
			// Access the viewport element within ScrollArea if possible (implementation dependent)
			// This might require inspecting the rendered output of ScrollArea or its documentation
			// For a basic approach, we target the ref itself, assuming it's the scrollable container
			const scrollableElement = scrollAreaRef.current.querySelector(
				"[data-radix-scroll-area-viewport]"
			); // Example selector based on potential implementation
			if (scrollableElement) {
				scrollableElement.scrollTop = scrollableElement.scrollHeight;
			} else {
				// Fallback if specific viewport selector doesn't work
				scrollAreaRef.current.scrollTop = scrollAreaRef.current.scrollHeight;
			}
		}
	}, [messages]);

	return (
		<div className="flex flex-col h-full border rounded-lg shadow-sm bg-card text-card-foreground">
			<h3 className="text-lg font-semibold p-4 border-b">Chat</h3>
			<ScrollArea className="flex-grow p-4" ref={scrollAreaRef}>
				<div className="space-y-4">
					{messages.length === 0 && !disabled && (
						<p className="text-muted-foreground text-center">
							No messages yet. Start chatting!
						</p>
					)}
					{messages.length === 0 && disabled && (
						<p className="text-muted-foreground text-center">
							Chat unavailable. Start a call to enable chat.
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
								className={`max-w-[75%] rounded-lg px-3 py-2 text-sm ${
									msg.sender === "local"
										? "bg-primary text-primary-foreground"
										: "bg-secondary text-secondary-foreground"
								}`}
							>
								<p>{msg.text}</p>
								<span className="text-xs opacity-70 block text-right mt-1">
									{format(new Date(msg.timestamp), "HH:mm")}
								</span>
							</div>
						</div>
					))}
				</div>
			</ScrollArea>
			<div className="p-4 border-t flex items-center gap-2">
				<Input
					placeholder={
						disabled ? "Start a call to chat..." : "Type a message..."
					}
					value={newMessage}
					onChange={(e) => setNewMessage(e.target.value)}
					onKeyDown={handleKeyDown}
					disabled={disabled}
					aria-label="Chat message input"
				/>
				<Button
					onClick={handleSend}
					disabled={disabled || !newMessage.trim()}
					size="icon"
					aria-label="Send chat message"
				>
					<Send className="h-4 w-4" />
				</Button>
			</div>
		</div>
	);
};

export default ChatInterface;
