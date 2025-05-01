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
	const viewportRef = useRef<HTMLDivElement>(null); // Ref for the viewport div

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
		if (viewportRef.current) {
			viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
		}
	}, [messages]);

	return (
		// Ensure flex column and height fill
		<div className={cn("flex flex-col h-full", className)}>
			<h3 className="text-base sm:text-lg font-semibold p-2 sm:p-3 border-b text-center shrink-0">
				Chat
			</h3>
			{/* ScrollArea wraps the message list */}
			<ScrollArea className="flex-grow p-2 sm:p-3" ref={scrollAreaRef}>
				{/* Viewport ref is applied here */}
				<div className="space-y-2 sm:space-y-3" ref={viewportRef}>
					{messages.length === 0 && !disabled && (
						<p className="text-muted-foreground text-center text-xs sm:text-sm py-4">
							No messages yet.
						</p>
					)}
					{messages.length === 0 && disabled && (
						<p className="text-muted-foreground text-center text-xs sm:text-sm py-4">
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
								className={`max-w-[80%] rounded-lg px-2 py-1 sm:px-3 sm:py-1.5 text-xs sm:text-sm shadow-sm ${
									msg.sender === "local"
										? "bg-primary text-primary-foreground"
										: "bg-secondary text-secondary-foreground"
								}`}
							>
								<p>{msg.text}</p>
								<span className="text-[10px] sm:text-xs opacity-70 block text-right mt-0.5">
									{format(new Date(msg.timestamp), "HH:mm")}
								</span>
							</div>
						</div>
					))}
				</div>
			</ScrollArea>
			{/* Input area sticks to bottom */}
			<div className="p-2 sm:p-3 border-t flex items-center gap-2 bg-background shrink-0">
				<Input
					placeholder={disabled ? "Chat disabled" : "Send a message..."}
					value={newMessage}
					onChange={(e) => setNewMessage(e.target.value)}
					onKeyDown={handleKeyDown}
					disabled={disabled}
					aria-label="Chat message input"
					className="h-9 text-sm" // Consistent input size
				/>
				<Button
					onClick={handleSend}
					disabled={disabled || !newMessage.trim()}
					size="icon"
					aria-label="Send chat message"
					className="h-9 w-9 shrink-0"
				>
					<Send className="h-4 w-4" />
				</Button>
			</div>
		</div>
	);
};

export default ChatInterface;
