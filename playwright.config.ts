import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const port = Number(process.env.TEST_PORT) || 3100;
// The server uses HTTPS as soon as there is a certificate.
const url = `${existsSync("cert/cert.pem") ? "https" : "http"}://localhost:${port}`;

export default defineConfig({
	testDir: "tests",
	timeout: 30_000,
	// Every test uses its own room, so they can share one server.
	fullyParallel: true,
	workers: process.env.CI ? 1 : 3,
	use: {
		baseURL: url,
		ignoreHTTPSErrors: true,
		// Locally, use the installed Chrome. CI installs Chromium.
		channel: process.env.CI ? undefined : "chrome",
		permissions: ["camera", "microphone"],
		launchOptions: {
			args: [
				"--use-fake-device-for-media-stream",
				"--use-fake-ui-for-media-stream",
				"--autoplay-policy=no-user-gesture-required",
			],
		},
	},
	webServer: {
		command: "pnpm start",
		url,
		ignoreHTTPSErrors: true,
		env: { PORT: String(port), ANNOUNCED_IP: "127.0.0.1" },
	},
});
