"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "@/hooks/use-toast";
import { INITIAL_STATE, RoomClient } from "@/lib/room-client";

/** Connect to the server and expose the room to React. */
export function useRoom() {
	const [client] = useState(
		() =>
			new RoomClient((title, description, isError) =>
				toast({ title, description, variant: isError ? "destructive" : "default" }),
			),
	);

	useEffect(() => {
		client.connect();
		return () => client.disconnect();
	}, [client]);

	const state = useSyncExternalStore(client.subscribe, client.getState, () => INITIAL_STATE);
	return { client, ...state };
}
