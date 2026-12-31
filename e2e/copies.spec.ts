import { expect, test, type APIRequestContext } from "@playwright/test";
import { Kiosk, layoutWith, resetBooth, snapshot, waitForWorker } from "./helpers";

test.beforeEach(async ({ request }) => {
  await waitForWorker(request);
  await resetBooth(request);
});

test.afterAll(async ({ request }) => {
  await resetBooth(request);
});

/** One guest through the one-photo layout to a print; returns the session's ID. */
async function takeOnePhoto(request: APIRequestContext): Promise<string> {
  const kiosk = await Kiosk.start(request, { templateId: (await layoutWith(request, 1)).id });
  await kiosk.reaches("review");
  await kiosk.prints();
  await kiosk.done();
  return kiosk.id;
}

const prints = async (request: APIRequestContext) => ((await (await request.get("/api/kiosk/prints")).json()) as { prints: { id: string }[] }).prints.map((p) => p.id);

async function refusal(request: APIRequestContext, id: string): Promise<string> {
  const res = await request.post(`/api/sessions/${id}/copy`);
  expect(res.status()).toBe(409);
  return ((await res.json()) as { error: string }).error;
}

test("a guest finds an earlier print and has a copy, once", async ({ request }) => {
  const id = await takeOnePhoto(request);
  expect((await snapshot(request)).booth).toMatchObject({ paperLeft: 17, inkLeft: 35 });
  expect((await prints(request))[0]).toBe(id);
  expect((await request.post(`/api/sessions/${id}/copy`)).ok()).toBeTruthy();
  // The copy is a print like the attendant's Reprint: it comes down the
  // same lane, takes a card and a print's ink, and leaves the session's
  // own print status alone.
  await expect.poll(async () => (await snapshot(request)).recent.find((s) => s.id === id)?.printCount).toBe(2);
  const after = await snapshot(request);
  expect(after.recent.find((s) => s.id === id)).toMatchObject({ guestCopies: 1, print: "printed", phase: "done" });
  expect(after.booth).toMatchObject({ paperLeft: 16, inkLeft: 34 });

  expect(await refusal(request, id)).toBe("This print has had its copy");
  expect((await snapshot(request)).recent.find((s) => s.id === id)?.guestCopies).toBe(1);
});

test("copies keep the last cards for new guests, and the attendant can switch them off", async ({ request }) => {
  const id = await takeOnePhoto(request);
  await request.patch("/api/admin/booth", { data: { paperLeft: 2 } });
  expect(await refusal(request, id)).toMatch(/kept for new photos/);
  await request.patch("/api/admin/booth", { data: { paperLeft: 18, guestCopyLimit: 0 } });
  await refusal(request, id);
  await request.patch("/api/admin/booth", { data: { guestCopyLimit: 1 } });
  expect((await request.post(`/api/sessions/${id}/copy`)).ok()).toBeTruthy();
});

test("a deleted session is not offered for a copy", async ({ request }) => {
  const id = await takeOnePhoto(request);
  expect(await prints(request)).toContain(id);
  expect((await request.delete(`/api/admin/sessions/${id}`)).ok()).toBeTruthy();
  expect(await prints(request)).not.toContain(id);
  await refusal(request, id);
});
