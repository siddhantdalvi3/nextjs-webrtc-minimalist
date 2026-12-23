import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Short display name for a participant, made from the connection id. */
export function guestName(peerId: string) {
	return `Guest ${peerId.slice(0, 4)}`;
}
