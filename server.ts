import { createWorker } from "mediasoup";
import type { Worker } from "mediasoup/types";
import next from "next";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { Server } from "socket.io";
import { announcedAddress, workerCount } from "./server/config";
import { handleRooms } from "./server/rooms";

const port = Number(process.env.PORT) || 3000;
const dev = process.env.NODE_ENV !== "production";
const certFiles = { key: "cert/key.pem", cert: "cert/cert.pem" };

async function startWorkers(): Promise<() => Worker> {
	const workers = await Promise.all(
		Array.from({ length: workerCount }, () => createWorker({ logLevel: "warn" })),
	);
	for (const worker of workers) {
		worker.on("died", (error) => {
			console.error("A mediasoup worker died, stopping the server:", error);
			process.exit(1);
		});
	}
	let index = 0;
	return () => workers[index++ % workers.length];
}

async function main() {
	// Exit before the workers report that they were stopped too.
	for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));

	const useHttps = existsSync(certFiles.key) && existsSync(certFiles.cert);
	const app = next({ dev, port });
	const [nextWorker] = await Promise.all([startWorkers(), app.prepare()]);

	const handle = app.getRequestHandler();
	const server = useHttps
		? createHttpsServer(
				{ key: readFileSync(certFiles.key), cert: readFileSync(certFiles.cert) },
				(req, res) => void handle(req, res),
			)
		: createHttpServer((req, res) => void handle(req, res));

	handleRooms(new Server(server, { transports: ["websocket"] }), nextWorker);

	server.listen(port, () => {
		console.log(`Ready on ${useHttps ? "https" : "http"}://localhost:${port}`);
		console.log(`Media address: ${announcedAddress}`);
		if (!useHttps) {
			console.log("No certificate in cert/. Browsers only allow the camera on localhost.");
		}
	});
}

main().catch((error) => {
	console.error("Could not start the server:", error);
	process.exit(1);
});
