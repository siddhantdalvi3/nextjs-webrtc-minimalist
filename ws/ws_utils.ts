import type { Server, Socket } from "socket.io";

// Simple in-memory store for peers (replace with DB/Redis for production)
const peers = new Map<string, string>(); // Map socket.id -> peerId (could be username, etc.)
const rooms = new Map<string, Set<string>>(); // Map roomId -> Set<socket.id>

export function WebsocketConnection(io: Server) {
	console.log("Setting up Socket.IO connection handler");

	io.on("connection", (socket: Socket) => {
		console.log(`User connected: ${socket.id}`);
		peers.set(socket.id, socket.id); // Use socket ID as peer ID initially

		// --- Basic Room Management (Example) ---
		socket.on("join-room", (roomId: string) => {
			console.log(`Socket ${socket.id} joining room ${roomId}`);
			socket.join(roomId);

			if (!rooms.has(roomId)) {
				rooms.set(roomId, new Set());
			}
			rooms.get(roomId)?.add(socket.id);

			// Notify others in the room
			socket.to(roomId).emit("peer-joined", socket.id);

			// Send existing peers in the room to the new joiner
			const existingPeers = Array.from(rooms.get(roomId) || []).filter(
				(peerId) => peerId !== socket.id
			);
			socket.emit("existing-peers", existingPeers);
			console.log(
				`Peers in room ${roomId}:`,
				Array.from(rooms.get(roomId) || [])
			);
		});

		// --- WebRTC Signaling Handlers ---

		socket.on(
			"offer",
			(payload: { targetSocketId: string; sdp: RTCSessionDescriptionInit }) => {
				console.log(`Offer from ${socket.id} to ${payload.targetSocketId}`);
				io.to(payload.targetSocketId).emit("offer", {
					senderSocketId: socket.id,
					sdp: payload.sdp,
				});
			}
		);

		socket.on(
			"answer",
			(payload: { targetSocketId: string; sdp: RTCSessionDescriptionInit }) => {
				console.log(`Answer from ${socket.id} to ${payload.targetSocketId}`);
				io.to(payload.targetSocketId).emit("answer", {
					senderSocketId: socket.id,
					sdp: payload.sdp,
				});
			}
		);

		socket.on(
			"ice-candidate",
			(payload: { targetSocketId: string; candidate: RTCIceCandidateInit }) => {
				// console.log(`ICE Candidate from ${socket.id} to ${payload.targetSocketId}:`, payload.candidate); // Can be verbose
				console.log(
					`ICE Candidate from ${socket.id} to ${payload.targetSocketId}`
				);
				io.to(payload.targetSocketId).emit("ice-candidate", {
					senderSocketId: socket.id,
					candidate: payload.candidate,
				});
			}
		);

		// --- Disconnection Handling ---
		socket.on("disconnect", (reason) => {
			console.log(`User disconnected: ${socket.id}, Reason: ${reason}`);
			peers.delete(socket.id);

			// Remove peer from all rooms they were in
			let roomToRemoveFrom: string | null = null;
			for (const [roomId, members] of rooms.entries()) {
				if (members.has(socket.id)) {
					members.delete(socket.id);
					roomToRemoveFrom = roomId;
					console.log(`Removed ${socket.id} from room ${roomId}`);
					// Notify remaining members in the room
					socket.to(roomId).emit("peer-left", socket.id);
					if (members.size === 0) {
						console.log(`Room ${roomId} is now empty, removing.`);
						rooms.delete(roomId);
					}
					break; // Assume user is only in one room for this simple example
				}
			}
			console.log("Remaining peers:", Array.from(peers.keys()));
			if (roomToRemoveFrom)
				console.log(
					`Peers in room ${roomToRemoveFrom}:`,
					Array.from(rooms.get(roomToRemoveFrom) || [])
				);
		});
	});
}
