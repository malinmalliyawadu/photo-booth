import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { CREW_SIZE, Kiosk, crewPhoto, layoutWith, pixels, resetBooth, snapshot, waitForWorker } from "./helpers";

/** A session from the first countdown to the print, by the requests the iPad app makes. */
test.beforeEach(async ({ request }) => {
  await waitForWorker(request);
  await resetBooth(request);
});

test.afterAll(async ({ request }) => {
  await resetBooth(request);
});

test("the iPad takes every photo, and the guests get the print they settled on", async ({ request }) => {
  await request.patch("/api/admin/booth", { data: { cameraMode: "ipad" } });
  const layout = await layoutWith(request, 4);
  const kiosk = await Kiosk.start(request, { templateId: layout.id });
  // The frame is held until it is asked for, and only the photo asked for is taken.
  expect((await kiosk.send(1, await crewPhoto())).status()).toBe(409);
  await kiosk.reaches("capturing", 1);
  expect((await kiosk.send(2, await crewPhoto())).status()).toBe(409);
  for (let shot = 1; shot <= 4; shot++) await kiosk.takes(shot, await crewPhoto());

  // The camera's own frames, kept as they were taken.
  const reviewed = await kiosk.reaches("review");
  expect(reviewed.shots).toHaveLength(4);
  expect(reviewed).toMatchObject({ filter: "colour", mirrored: false });
  for (const shot of reviewed.shots) {
    const meta = await sharp(await (await request.get(shot.url)).body()).metadata();
    expect(meta).toMatchObject({ format: "jpeg", ...CREW_SIZE });
  }

  await kiosk.tap("filter", { filter: "mono" });
  await kiosk.tap("mirror", { mirrored: true });
  // A guest still deciding asks for more time: the deadline is a full review's worth from the tap.
  const deadline = (await snapshot(request)).session!.timeoutAt!;
  await kiosk.tap("still-here");
  expect((await snapshot(request)).session!.timeoutAt! > deadline).toBe(true);

  const printed = await kiosk.prints();
  expect(printed.print).toBe("printed");
  expect((await snapshot(request)).booth).toMatchObject({ paperLeft: 17, inkLeft: 35 });
  for (const url of [printed.compositeUrl, printed.thumbUrl]) await pixels(request, url!);

  // The look and the mirror are in the JPEG: grey, and the photo the other way round.
  const web = await pixels(request, printed.webUrl!);
  const slot = layout.slots[0]!;
  const scale = web.width / layout.width;
  const shown = { left: Math.round(slot.x * scale), top: Math.round(slot.y * scale), width: Math.round(slot.width * scale), height: Math.round(slot.height * scale) };
  const cut = await sharp(web.data, { raw: { width: web.width, height: web.height, channels: 3 } }).extract(shown).resize(60, 40, { fit: "fill" }).raw().toBuffer();
  let tint = 0;
  for (let i = 0; i < cut.length; i += 3) tint += Math.abs(cut[i]! - cut[i + 2]!);
  expect(tint / (cut.length / 3)).toBeLessThan(4);
  const frame = sharp(await crewPhoto()).resize(shown.width, shown.height, { fit: "cover" }).grayscale();
  const small = async (flop: boolean) => sharp(await frame.clone().flop(flop).png().toBuffer()).resize(60, 40, { fit: "fill" }).toColourspace("srgb").removeAlpha().raw().toBuffer();
  const off = (a: Buffer) => a.reduce((sum, v, i) => sum + Math.abs(v - cut[i]!), 0) / a.length;
  expect(off(await small(true))).toBeLessThan(off(await small(false)) / 2);

  await kiosk.done();
  expect((await snapshot(request)).recent[0]).toMatchObject({ id: kiosk.id, phase: "done", filter: "mono", mirrored: true });
});

test("an iPad that cannot take the photo ends the session after three tries, and says why", async ({ request }) => {
  await request.patch("/api/admin/booth", { data: { cameraMode: "ipad" } });
  const report = { status: "error", detail: "The camera is not allowed" };
  expect((await request.put("/api/kiosk/camera", { data: report })).ok()).toBeTruthy();
  expect((await snapshot(request)).components.camera).toMatchObject(report);

  const kiosk = await Kiosk.start(request, { templateId: (await layoutWith(request, 1)).id });
  for (let tries = 0; tries < 3; tries++) {
    await kiosk.reaches("capturing", 1);
    await kiosk.tap("shots/1/failed", { reason: "no picture" });
  }
  const after = await snapshot(request);
  expect(after.session).toBeNull();
  expect(after.recent[0]).toMatchObject({ id: kiosk.id, phase: "failed", reason: "iPad camera: no picture" });

  // With another camera the worker answers for it, and an iPad left open is told no.
  await request.patch("/api/admin/booth", { data: { cameraMode: "fake" } });
  expect((await request.put("/api/kiosk/camera", { data: report })).status()).toBe(409);
});

test("starting over, a paused booth and a locked layout", async ({ request }) => {
  const one = await layoutWith(request, 1);
  const four = await layoutWith(request, 4);
  const kiosk = await Kiosk.start(request, { templateId: four.id });
  // One session at a time.
  expect((await request.post("/api/sessions", { data: { templateId: one.id } })).status()).toBe(409);
  await kiosk.tap("cancel");
  const after = await snapshot(request);
  expect(after.session).toBeNull();
  expect(after.recent[0]).toMatchObject({ id: kiosk.id, phase: "abandoned" });

  await request.patch("/api/admin/booth", { data: { paused: true } });
  expect((await request.post("/api/sessions", { data: { templateId: one.id } })).status()).toBe(409);
  await request.patch("/api/admin/booth", { data: { paused: false, lockedTemplateId: one.id } });
  expect((await request.post("/api/sessions", { data: { templateId: four.id } })).status()).toBe(400);
  await (await Kiosk.start(request, { templateId: one.id })).reaches("review");
});

test("an empty paper tray skips the print, and a print that finishes after Done is still recorded", async ({ request }) => {
  const layout = await layoutWith(request, 1);
  await request.patch("/api/admin/booth", { data: { paperLeft: 0 } });
  const first = await Kiosk.start(request, { templateId: layout.id });
  await first.reaches("review");
  expect((await first.prints()).print).toBe("skipped");
  expect((await snapshot(request)).booth).toMatchObject({ paperLeft: 0, inkLeft: 36 });
  await first.done();

  // Refilled. This guest taps Done before the print is out: it still lands on the session, and the paper and ink come down.
  await request.patch("/api/admin/booth", { data: { paperLeft: 18 } });
  const second = await Kiosk.start(request, { templateId: layout.id });
  await second.reaches("review");
  await second.tap("accept");
  await second.reaches("delivering");
  await second.done();
  await expect.poll(async () => (await snapshot(request)).recent.find((r) => r.id === second.id)?.print).toBe("printed");
  expect((await snapshot(request)).booth).toMatchObject({ paperLeft: 17, inkLeft: 35 });
});

test("a blink costs one photo, and retaking them all keeps the look and the mirror", async ({ request }) => {
  const kiosk = await Kiosk.start(request, { templateId: (await layoutWith(request, 4)).id });
  const before = (await kiosk.reaches("review")).shots.map((s) => s.url);
  await kiosk.tap("filter", { filter: "vintage" });
  await kiosk.tap("mirror", { mirrored: true });

  await kiosk.tap("retake", { shot: 2 });
  expect((await snapshot(request)).session).toMatchObject({ phase: "countdown", shot: 2, redo: true });
  const redone = await kiosk.reaches("review");
  expect(redone).toMatchObject({ takenCount: 4, redo: false });
  const after = redone.shots.map((s) => s.url);
  // A new name for the new photo, since /media is cached for good; the others are untouched.
  expect(after[1]).not.toBe(before[1]);
  expect([after[0], after[2], after[3]]).toEqual([before[0], before[2], before[3]]);
  expect((await request.get(before[1]!)).status()).toBe(404);

  // Only a photo the layout has.
  expect((await kiosk.post("retake", { shot: 5 })).status()).toBe(409);
  expect((await kiosk.post("retake", { shot: "two" })).status()).toBe(400);

  await kiosk.tap("retake");
  expect((await snapshot(request)).session).toMatchObject({ phase: "countdown", shot: 1, shots: [], filter: "vintage", mirrored: true });
  const all = await kiosk.reaches("review");
  expect(all).toMatchObject({ filter: "vintage", mirrored: true });
  expect(all.shots.map((s) => s.url).filter((url) => after.includes(url))).toEqual([]);
});

test("a disposable camera’s light leak, dark corners and grain are in the print, and never on the layout", async ({ request }) => {
  await request.patch("/api/admin/booth", { data: { cameraMode: "ipad" } });
  const layout = await layoutWith(request, 1);
  const grey = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#808080" } }).jpeg().toBuffer();
  const print = async (filter: string) => {
    const kiosk = await Kiosk.start(request, { templateId: layout.id });
    await kiosk.takes(1, grey);
    await kiosk.reaches("review");
    await kiosk.tap("filter", { filter });
    // The leak stays where it is when the photo is flipped.
    await kiosk.tap("mirror", { mirrored: true });
    const web = await pixels(request, (await kiosk.prints()).webUrl!);
    await kiosk.done();
    return web;
  };
  const [plain, disposable] = [await print("colour"), await print("disposable")];
  const slot = layout.slots[0]!;
  const scale = plain.width / layout.width;
  /** The colour around a place in the photo, by fractions of its slot, and how far its pixels are from it. */
  const around = (web: typeof plain, x: number, y: number) => {
    const at = { x: Math.round((slot.x + slot.width * x) * scale), y: Math.round((slot.y + slot.height * y) * scale) };
    const seen: number[][] = [];
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) seen.push([0, 1, 2].map((c) => web.data[((at.y + dy) * web.width + at.x + dx) * 3 + c]!));
    const mean = [0, 1, 2].map((c) => seen.reduce((sum, p) => sum + p[c]!, 0) / seen.length);
    return { r: mean[0]!, b: mean[2]!, grain: seen.reduce((sum, p) => sum + Math.abs(p[1]! - mean[1]!), 0) / seen.length };
  };
  const middle = around(disposable, 0.6, 0.5);
  const left = around(disposable, 0.06, 0.6);
  expect(left.r - left.b).toBeGreaterThan(middle.r - middle.b + 25);
  expect(around(disposable, 0.96, 0.06).r).toBeLessThan(middle.r - 40);
  expect(middle.grain).toBeGreaterThan(around(plain, 0.6, 0.5).grain + 2);
  // The corner of the card.
  for (let c = 0; c < 3; c++) expect(Math.abs(disposable.data[c]! - plain.data[c]!)).toBeLessThan(4);
});

test("the API refuses a filter the booth does not offer, or a filter or mirror chosen too late", async ({ request }) => {
  await request.patch("/api/admin/booth", { data: { filters: ["pop", "colour", "colour"] } });
  // Stored tidy: catalogue order, no duplicates.
  expect((await snapshot(request)).booth.filters).toEqual(["colour", "pop"]);
  expect((await request.patch("/api/admin/booth", { data: { filters: [] } })).status()).toBe(400);

  const layout = await layoutWith(request, 1);
  const kiosk = await Kiosk.start(request, { templateId: layout.id });
  // Too early: the photo is not taken yet.
  expect((await kiosk.post("filter", { filter: "pop" })).status()).toBe(409);
  expect((await kiosk.post("mirror", { mirrored: true })).status()).toBe(409);
  await kiosk.reaches("review");

  const refused = await kiosk.post("filter", { filter: "mono" });
  expect(refused.status()).toBe(400);
  expect(((await refused.json()) as { error: string }).error).toMatch(/not offered/);
  expect((await kiosk.post("filter", { filter: "sepia" })).status()).toBe(400);
  await kiosk.tap("filter", { filter: "pop" });
  expect((await kiosk.post("mirror", { mirrored: "yes" })).status()).toBe(400);
  await kiosk.tap("mirror", { mirrored: true });
  expect((await snapshot(request)).session).toMatchObject({ filter: "pop", mirrored: true });

  // Too late: the print is on its way.
  await kiosk.tap("accept");
  expect((await kiosk.post("filter", { filter: "colour" })).status()).toBe(409);
  expect((await kiosk.post("mirror", { mirrored: false })).status()).toBe(409);
  expect((await snapshot(request)).session).toMatchObject({ filter: "pop", mirrored: true });
  await kiosk.reaches("delivering");
  await kiosk.done();

  // With one on offer nobody is asked, and that is the look they get.
  await request.patch("/api/admin/booth", { data: { filters: ["mono"] } });
  await Kiosk.start(request, { templateId: layout.id });
  expect((await snapshot(request)).session?.filter).toBe("mono");
});
