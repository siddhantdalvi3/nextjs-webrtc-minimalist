import { createServer } from "https";
import { parse } from "url";
import next from "next";
import { readFileSync } from "fs";
import { join } from "path";
import { WebsocketConnection } from "./ws/ws_utils"; // Will create this next
import { Server as SocketIOServer } from "socket.io";
import { fileURLToPath } from "url";
import { createWorker } from "mediasoup";
import { config, numWorkers } from "./mediasoup.config"; // Import mediasoup config
import { Worker, WorkerLogLevel, WorkerLogTag } from "mediasoup/types";

const port = parseInt(process.env.PORT || "3000", 10);
const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const options = {
	key: readFileSync(join(__dirname, "cert", "key.pem")),
	cert: readFileSync(join(__dirname, "cert", "cert.pem")),
	ca: readFileSync(join(__dirname, "cert", "csr.pem")),
};

// --- Mediasoup Worker Management ---
const workers: Worker[] = [];
let nextWorkerIndex = 0;

async function createWorkers() {
	console.log(`Creating ${numWorkers} mediasoup workers...`);
	for (let i = 0; i < numWorkers; i++) {
		const worker = await createWorker({
			...config.mediasoup.worker, // Spread worker settings from config
			logLevel: config.mediasoup.worker.logLevel as WorkerLogLevel, // Type assertion
			logTags: config.mediasoup.worker.logTags as WorkerLogTag[], // Type assertion
		});

		worker.on("died", (error) => {
			console.error("mediasoup worker died (error: %s)", error);
			// Implement logic to handle worker death (e.g., restart, migrate rooms)
			// For now, just exit
			process.exit(1);
		});

		console.log(`mediasoup worker ${worker.pid} created`);
		workers.push(worker);
	}
}

// Function to get the next worker in a round-robin fashion
function getMediasoupWorker() {
	const worker = workers[nextWorkerIndex];
	nextWorkerIndex = (nextWorkerIndex + 1) % workers.length;
	return worker;
}

// --- Server Startup ---
async function run() {
	// 1. Create mediasoup workers first
	await createWorkers();

	// 2. Prepare the Next.js app
	await app.prepare();

	// 3. Create the HTTP/HTTPS server
	let server;
	if (options) {
		server = createServer(
			{ ...options, rejectUnauthorized: false }, // RejectUnauthorized only for local dev
			(req, res) => {
				if (!req.url) {
					res.statusCode = 400;
					res.end("Bad Request: URL is missing");
					return;
				}
				const parsedUrl = parse(req.url, true);
				handle(req, res, parsedUrl);
			}
		);
	} else {
		const http = await import("http"); // Dynamic import for http module
		server = http.createServer((req, res) => {
			if (!req.url) {
				res.statusCode = 400;
				res.end("Bad Request: URL is missing");
				return;
			}
			const parsedUrl = parse(req.url, true);
			handle(req, res, parsedUrl);
		});
		console.warn(
			"WARNING: Running in HTTP mode. WebRTC/mediasoup requires HTTPS."
		);
	}

	// 4. Attach Socket.IO
	const io = new SocketIOServer(server, {
		cors: { origin: "*" }, // Adjust for production
		// path: "/mediasoup", // Keep if client uses this path
		transports: ["websocket"],
	});

	// 5. Setup Socket.IO event handling (passing the worker getter)
	WebsocketConnection(io, getMediasoupWorker);

	// 6. Start listening
	server.listen(port, (err?: Error) => {
		if (err) throw err;
		const protocol = options ? "https" : "http";
		console.log(
			`> Server listening at ${protocol}://localhost:${port} as ${
				dev ? "development" : process.env.NODE_ENV
			}`
		);
	});
}

run().catch((ex) => {
	console.error("Error during server startup:", ex);
	process.exit(1);
});
