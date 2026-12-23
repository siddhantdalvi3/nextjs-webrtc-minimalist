import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";

async function join(browser: Browser, room: string): Promise<Page> {
	const page = await (await browser.newContext()).newPage();
	await page.goto("/");
	await page.getByLabel("Room name").fill(room);
	await page.getByRole("button", { name: "Join" }).click();
	await expect(page.getByRole("button", { name: "Leave room" })).toBeVisible();
	await expectMoving(page, "You");
	return page;
}

const tile = (page: Page, label: string | RegExp) => page.locator("figure").filter({ hasText: label });
const guests = (page: Page) => tile(page, /Guest \S{4}$/);

/** Check that the tile's video really advances and is not black. */
async function expectMoving(page: Page, label: string | RegExp) {
	const video = tile(page, label).locator("video").first();
	const sample = () =>
		video.evaluate((element: HTMLVideoElement) => {
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 32;
			const context = canvas.getContext("2d")!;
			context.drawImage(element, 0, 0, 32, 32);
			const brightest = Math.max(
				...context.getImageData(0, 0, 32, 32).data.filter((_, index) => index % 4 !== 3),
			);
			return { frames: element.getVideoPlaybackQuality().totalVideoFrames, brightest };
		});
	await expect.poll(async () => (await sample()).brightest, { timeout: 15_000 }).toBeGreaterThan(50);
	const before = (await sample()).frames;
	await expect.poll(async () => (await sample()).frames, { timeout: 10_000 }).toBeGreaterThan(before + 3);
}

test("two people see each other, and a late third person sees both", async ({ browser }) => {
	const room = randomUUID();
	const first = await join(browser, room);
	const second = await join(browser, room);
	await expectMoving(first, /Guest/);
	await expectMoving(second, /Guest/);

	const third = await join(browser, room);
	await expect(guests(third)).toHaveCount(2);
	await expect(guests(third).getByLabel("Camera off")).toHaveCount(0);
	await expect(guests(first)).toHaveCount(2);

	const received = await guests(third)
		.locator("video")
		.evaluateAll((videos) =>
			videos.map((video) => {
				const stream = (video as HTMLVideoElement).srcObject as MediaStream;
				return stream.getTracks().map((track) => track.kind).sort();
			}),
		);
	expect(received).toEqual([["audio", "video"], ["audio", "video"]]);
});

test("rooms are separate", async ({ browser }) => {
	const room = randomUUID();
	const first = await join(browser, `${room}-a`);
	const second = await join(browser, `${room}-b`);
	await expect(first.getByRole("status").first()).toHaveText("1 in the room");
	await expect(guests(second)).toHaveCount(0);
});

test("chat reaches the other person", async ({ browser }) => {
	const room = randomUUID();
	const first = await join(browser, room);
	const second = await join(browser, room);
	await expect(guests(first)).toHaveCount(1);

	await first.getByLabel("Message").fill("Hallo!");
	await first.getByLabel("Message").press("Enter");
	await expect(second.getByRole("log")).toContainText("Hallo!");
	await expect(first.getByRole("log")).toContainText("You");
});

test("screen sharing starts and stops for everyone", async ({ browser }) => {
	const room = randomUUID();
	const first = await join(browser, room);
	const second = await join(browser, room);
	await expectMoving(second, /Guest/);

	await first.getByRole("button", { name: "Share screen" }).click();
	await expectMoving(second, /’s screen/);
	await expectMoving(second, /Guest \S{4}$/);

	await first.getByRole("button", { name: "Stop sharing screen" }).click();
	await expect(tile(second, /’s screen/)).toHaveCount(0);
	await expectMoving(second, /Guest/);
});

test("others see when the microphone or camera is off", async ({ browser }) => {
	const room = randomUUID();
	const first = await join(browser, room);
	const second = await join(browser, room);
	await expectMoving(second, /Guest/);

	await first.getByRole("button", { name: "Mute microphone" }).click();
	await expect(guests(second).getByLabel("Microphone off")).toBeVisible();
	await first.getByRole("button", { name: "Turn camera off" }).click();
	await expect(guests(second).getByLabel("Camera off")).toBeVisible();

	await first.getByRole("button", { name: "Turn camera on" }).click();
	await expect(guests(second).getByLabel("Camera off")).toHaveCount(0);
	await expectMoving(second, /Guest/);
});

test("leaving works, and the person can come back", async ({ browser }) => {
	const room = randomUUID();
	const first = await join(browser, room);
	const second = await join(browser, room);
	await expect(guests(first)).toHaveCount(1);

	await second.getByRole("button", { name: "Leave room" }).click();
	await expect(guests(first)).toHaveCount(0);
	await second.waitForTimeout(1000);
	await expect(second.getByRole("button", { name: "Join" })).toBeEnabled();

	await second.getByRole("button", { name: "Join" }).click();
	await expectMoving(second, /Guest/);
	await expectMoving(first, /Guest/);

	await second.close();
	await expect(guests(first)).toHaveCount(0);
});
