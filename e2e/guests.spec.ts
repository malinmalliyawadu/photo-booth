import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import QRCode from "qrcode";
import sharp from "sharp";
import type { Snapshot } from "@booth/db";
import { photoAsCamera, resetBooth, snapshot, waitForWorker } from "./helpers";

/**
 * A guest holds the QR code from their invitation up to the iPad and the
 * photos are tagged with their name. The gallery is stood in for at the
 * kiosk's own route, so the code is really read off the camera, by the
 * real reader, and the booth needs no gallery for the test; it does need
 * GALLERY_GUEST_URL (playwright.config.ts gives it one).
 */
const CREW = path.join(import.meta.dirname, "fixtures/crew.jpg");
const TOKEN = "abcdefghjkmnpqrstuvw";

let host: string;

test.beforeEach(async ({ request }) => {
  await waitForWorker(request);
  await resetBooth(request);
  await request.patch("/api/admin/booth", { data: { cameraMode: "ipad" } });
  const { guests } = await snapshot(request);
  test.skip(guests.kind !== "on", "this booth reads no codes: GALLERY_GUEST_URL is unset");
  if (guests.kind === "on") host = guests.host;
});

test.afterAll(async ({ request }) => {
  await resetBooth(request);
});

/** The crew with somebody's phone held up: `text` as a QR code about 9% of the frame wide. */
async function holdUp(page: Page, text: string): Promise<void> {
  const crew = sharp(CREW);
  const { width, height } = await crew.metadata();
  const size = Math.round(width * 0.09);
  const code = await sharp(await QRCode.toBuffer(text, { margin: 3, width: 600, errorCorrectionLevel: "L" }))
    .resize(size)
    .rotate(8, { background: "#ffffff" })
    .toBuffer();
  const file = test.info().outputPath("held-up.jpg");
  await crew.composite([{ input: code, left: Math.round(width * 0.45), top: Math.round(height * 0.7) }]).jpeg({ quality: 85 }).toFile(file);
  await photoAsCamera(page, file);
}

async function getReady(page: Page, s: Snapshot): Promise<void> {
  const layout = s.templates.find((t) => t.active && t.shotCount === 1)!;
  await page.goto("/");
  await page.getByTestId("attract").click();
  await page.getByTestId(`layout-${layout.id}`).click();
  await expect(page.getByTestId("ready")).toBeVisible();
}

test("a guest's code puts their name on the photos, and never leaves the booth's server", async ({ page, request }) => {
  const link = `https://${host}/i/${TOKEN}`;
  await holdUp(page, link);
  const asked: unknown[] = [];
  await page.route("**/api/kiosk/guest", async (route) => {
    asked.push(route.request().postDataJSON());
    await route.fulfill({ json: { status: "known", name: "The Whitfields" } });
  });
  await getReady(page, await snapshot(request));
  const tag = page.getByTestId("guest-tag");
  await expect(tag).toHaveAttribute("data-status", "known");
  await expect(tag).toContainText("The Whitfields");

  // Taken off, it stays off while the same code is still in the frame.
  await page.getByTestId("guest-tag-clear").click();
  await expect(tag).toHaveAttribute("data-status", "none");
  await page.waitForTimeout(1500);
  await expect(tag).toHaveAttribute("data-status", "none");
  expect(asked).toEqual([{ code: link }]);

  // Held up afresh, the session starts with it.
  await getReady(page, await snapshot(request));
  await expect(tag).toHaveAttribute("data-status", "known");
  await page.getByTestId("start").click();
  await expect(page.getByTestId("live")).toBeVisible();
  const started = await snapshot(request);
  expect(started.session).toMatchObject({ guestName: "The Whitfields", tagged: true });
  // The snapshot is open to the whole Wi-Fi; the code is a credential.
  expect(JSON.stringify(started)).not.toContain(TOKEN);
});

test("a gallery that does not answer still lets the photos go with the code", async ({ page, request }) => {
  await holdUp(page, `https://${host}/i/${TOKEN}`);
  await page.route("**/api/kiosk/guest", (route) => route.fulfill({ json: { status: "unavailable" } }));
  await getReady(page, await snapshot(request));
  await expect(page.getByTestId("guest-tag")).toHaveAttribute("data-status", "unavailable");
  await page.getByTestId("start").click();
  await expect(page.getByTestId("live")).toBeVisible();
  expect((await snapshot(request)).session).toMatchObject({ guestName: null, tagged: true });
});

test("a code from the site that is nobody's tags nothing", async ({ page, request }) => {
  await holdUp(page, `https://${host}/i/dance/${TOKEN}`);
  await page.route("**/api/kiosk/guest", (route) => route.fulfill({ json: { status: "unknown" } }));
  await getReady(page, await snapshot(request));
  await expect(page.getByTestId("guest-tag")).toHaveAttribute("data-status", "unknown");
  await page.getByTestId("start").click();
  await expect(page.getByTestId("live")).toBeVisible();
  expect((await snapshot(request)).session).toMatchObject({ guestName: null, tagged: false });
});

test("any other code is neither remarked on nor asked about", async ({ page, request }) => {
  await holdUp(page, "WIFI:S:marquee;T:WPA;P:hunter2;;");
  let asked = 0;
  await page.route("**/api/kiosk/guest", (route) => {
    asked++;
    return route.fulfill({ json: { status: "unknown" } });
  });
  const loaded = page.waitForResponse((r) => r.url().endsWith(".wasm") && r.url().includes("zxing"));
  await getReady(page, await snapshot(request));
  await loaded;
  await page.waitForTimeout(2000);
  await expect(page.getByTestId("guest-tag")).toHaveAttribute("data-status", "none");
  expect(asked).toBe(0);

  // Nor does the API take one, whoever sends it; the photos go untagged.
  const layout = (await snapshot(request)).templates.find((t) => t.active && t.shotCount === 1)!;
  const res = await request.post("/api/sessions", { data: { templateId: layout.id, guest: { code: "https://elsewhere.example/i/x", name: "Nobody" } } });
  expect(res.status()).toBe(201);
  expect((await snapshot(request)).session).toMatchObject({ guestName: null, tagged: false });
});
