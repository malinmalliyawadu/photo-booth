import { expect, test, type APIRequestContext } from "@playwright/test";
import { ALL_PROPS, CREW_SIZE, Kiosk, crewFaces, crewPhoto, layoutWith, pixels, resetBooth, snapshot, waitForWorker } from "./helpers";

/**
 * The face props from the photo's faces to the print's pixels: the iPad
 * sends a group portrait of seven with the faces found in it, and the
 * compositor draws the props on them.
 */
test.beforeEach(async ({ request }) => {
  await waitForWorker(request);
  await resetBooth(request);
  await request.patch("/api/admin/booth", { data: { cameraMode: "ipad" } });
});

test.afterAll(async ({ request }) => {
  await resetBooth(request);
});

/** The crew's one-photo print in `prop`, with every head turned by `turn`. */
async function printIn(request: APIRequestContext, prop: string, turn?: { yaw: number; pitch: number }) {
  const kiosk = await Kiosk.start(request, { templateId: (await layoutWith(request, 1)).id, prop });
  const faces = (await crewFaces()).map((face) => ({ ...face, ...(turn ? { turn } : {}) }));
  await kiosk.takes(1, await crewPhoto(), faces);
  const [shot] = (await kiosk.reaches("review")).shots;
  expect(shot).toMatchObject({ ...CREW_SIZE, faces });
  const printed = await kiosk.prints();
  expect(printed.prop).toBe(prop);
  const web = await pixels(request, printed.webUrl!);
  await kiosk.done();
  return web;
}

/** How much of the picture two prints differ in, and how far down it the lowest difference is. */
function difference(a: Awaited<ReturnType<typeof pixels>>, b: typeof a) {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let changed = 0;
  let lowest = 0;
  for (let i = 0; i < a.data.length; i += 3) {
    const d = Math.abs(a.data[i]! - b.data[i]!) + Math.abs(a.data[i + 1]! - b.data[i + 1]!) + Math.abs(a.data[i + 2]! - b.data[i + 2]!);
    if (d <= 90) continue;
    changed++;
    lowest = Math.floor(i / 3 / a.width);
  }
  return { share: changed / (a.width * a.height), lowest: lowest / a.height };
}

test("the crowns are printed on the heads, turned as the guests are", async ({ request }) => {
  const plain = await printIn(request, "none");
  const front = await printIn(request, "crown");
  const turned = await printIn(request, "crown", { yaw: 30, pitch: 0 });
  const crowns = difference(plain, front);
  expect(crowns.share).toBeGreaterThan(0.002);
  expect(crowns.share).toBeLessThan(0.1);
  // On the heads, never down by the flags along the foot.
  expect(crowns.lowest).toBeLessThan(0.6);
  expect(difference(front, turned).share).toBeGreaterThan(crowns.share / 10);
});

test("a mix is kept as it was dealt, a guest to a seat, and may be changed on the review", async ({ request }) => {
  const deal = (turn: number) => ALL_PROPS.map((_, i) => ALL_PROPS[(i + turn) % ALL_PROPS.length]!);
  const mix = [deal(0), deal(5), deal(11)];
  const kiosk = await Kiosk.start(request, { templateId: (await layoutWith(request, 3)).id, prop: "mix", mix });
  for (let shot = 1; shot <= 3; shot++) await kiosk.takes(shot, await crewPhoto(), await crewFaces());
  const reviewed = await kiosk.reaches("review");
  expect(reviewed).toMatchObject({ prop: "mix", mix });
  for (const shot of reviewed.shots) expect(shot.faces!.map((f) => f.seat)).toEqual([0, 1, 2, 3, 4, 5, 6]);

  await kiosk.tap("prop", { prop: "veil" });
  expect((await snapshot(request)).session).toMatchObject({ prop: "veil", mix: null });
  const again = [deal(3), deal(7), deal(1)];
  await kiosk.tap("prop", { prop: "mix", mix: again });
  expect((await snapshot(request)).session).toMatchObject({ prop: "mix", mix: again });
  const printed = await kiosk.prints();
  // Baked into the JPEG by now, so the snapshot leaves the deal out.
  expect(printed).toMatchObject({ prop: "mix", mix: null });
  await pixels(request, printed.webUrl!);
});

test("faces that do not parse cost the props, never the photo", async ({ request }) => {
  const kiosk = await Kiosk.start(request, { templateId: (await layoutWith(request, 1)).id, prop: "crown" });
  await kiosk.takes(1, await crewPhoto(), [{ box: "nowhere" }]);
  const [shot] = (await kiosk.reaches("review")).shots;
  expect(shot).toMatchObject({ ...CREW_SIZE, faces: null });
  expect((await kiosk.prints()).print).toBe("printed");
});

test("a mix is only of what the booth offers, for every photo, and needs two", async ({ request }) => {
  const layout = await layoutWith(request, 1);
  await request.patch("/api/admin/booth", { data: { props: ["crown", "shades"] } });
  for (const mix of [undefined, [["crown"]], [["crown", "crown"]], [["crown", "veil"]], [["crown", "shades"], ["shades", "crown"]]]) {
    const refused = await request.post("/api/sessions", { data: { templateId: layout.id, prop: "mix", mix } });
    expect(refused.status(), JSON.stringify(mix)).toBe(400);
  }
});

test("a prop the booth does not offer is refused, before posing and on the review", async ({ request }) => {
  const layout = await layoutWith(request, 1);
  // Stored tidy: catalogue order, no duplicates, and "no props" is always a choice, never a setting.
  await request.patch("/api/admin/booth", { data: { props: ["tophat", "crown", "crown", "none"] } });
  expect((await snapshot(request)).booth.props).toEqual(["crown", "tophat"]);
  expect((await request.patch("/api/admin/booth", { data: { props: ["fez"] } })).status()).toBe(400);
  for (const prop of ["hearts", "fez"]) {
    expect((await request.post("/api/sessions", { data: { templateId: layout.id, prop } })).status()).toBe(400);
  }

  const kiosk = await Kiosk.start(request, { templateId: layout.id, prop: "tophat" });
  // Not while posing: the guests chose before the countdown.
  expect((await kiosk.post("prop", { prop: "crown" })).status()).toBe(409);
  await kiosk.takes(1, await crewPhoto(), await crewFaces());
  await kiosk.reaches("review");
  expect((await kiosk.post("prop", { prop: "hearts" })).status()).toBe(400);
  await kiosk.tap("prop", { prop: "none" });
  expect((await snapshot(request)).session?.prop).toBe("none");
});
