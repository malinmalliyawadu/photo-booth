import { expect, test } from "@playwright/test";
import { Kiosk, layoutWith, resetBooth, snapshot, waitForWorker } from "./helpers";

/** `POSE_READING_SECONDS` in core: what a countdown with an idea on the screen gains. */
const READING_SECONDS = 2;

/** The pose ideas: the plan the guests started with is the session's, and buys them time to read it. */
test.beforeEach(async ({ request }) => {
  await waitForWorker(request);
  await resetBooth(request);
  await request.patch("/api/admin/booth", { data: { poseIdeas: true } });
});

test.afterAll(async ({ request }) => {
  await resetBooth(request);
});

test("a plan lasts the session, retake and all, with time to read; without one the countdown is the booth's own", async ({ request }) => {
  const layout = await layoutWith(request, 1);
  const kiosk = await Kiosk.start(request, { templateId: layout.id, poses: ["jump"] });
  const planned = { poses: ["jump"], countdownSeconds: 1 + READING_SECONDS };
  expect((await snapshot(request)).session).toMatchObject(planned);
  await kiosk.reaches("review");
  await kiosk.tap("retake");
  expect((await snapshot(request)).session).toMatchObject(planned);
  await kiosk.tap("cancel");

  await Kiosk.start(request, { templateId: layout.id });
  expect((await snapshot(request)).session).toMatchObject({ poses: null, countdownSeconds: 1 });
});

test("a plan is refused when the booth offers none, or does not fit the layout", async ({ request }) => {
  const four = await layoutWith(request, 4);
  const start = (poses: string[]) => request.post("/api/sessions", { data: { templateId: four.id, poses } });
  expect((await start(["smile", "handstand", "jump", "roar"])).status()).toBe(400);
  const short = await start(["smile"]);
  expect(short.status()).toBe(400);
  expect(((await short.json()) as { error: string }).error).toMatch(/takes 4 photos/);

  await request.patch("/api/admin/booth", { data: { poseIdeas: false } });
  expect((await start(["smile", "peace", "wink", "jump"])).status()).toBe(400);
});
