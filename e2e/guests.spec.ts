import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { Kiosk, layoutWith, resetBooth, snapshot, waitForWorker } from "./helpers";

/**
 * A guest holds up the QR code from their invitation: the iPad app reads
 * it and the booth asks the gallery whose it is. The gallery here is a
 * server of this file's own, at the GALLERY_GUEST_URL that
 * playwright.config.ts gives the booth.
 */
const TOKEN = "abcdefghjkmnpqrstuvw";
let host: string;
let gallery: Server | null = null;
let asked: { authorization?: string; body: string }[] = [];
let reply: { status: number; body: unknown };

test.beforeEach(async ({ request }) => {
  await waitForWorker(request);
  await resetBooth(request);
  const { guests } = await snapshot(request);
  const local = guests.kind === "on" && /^(localhost|127\.0\.0\.1):\d+$/.test(guests.host);
  test.skip(!local, "this booth does not ask a gallery this test can stand in for: see GALLERY_GUEST_URL in playwright.config.ts");
  if (guests.kind === "on") host = guests.host;
  asked = [];
  reply = { status: 200, body: { name: "The  Whitfields" } };
  gallery = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      asked.push({ authorization: req.headers.authorization, body });
      res.writeHead(reply.status, { "content-type": "application/json" }).end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((listening, failed) => gallery!.once("error", failed).listen(Number(host.split(":")[1]), listening));
});

test.afterEach(async () => {
  await new Promise((closed) => (gallery ? gallery.close(closed) : closed(null)));
  gallery = null;
});

test.afterAll(async ({ request }) => {
  await resetBooth(request);
});

test("a guest's code puts their name on the photos, and never leaves the booth's server", async ({ request }) => {
  const code = `http://${host}/i/${TOKEN}`;
  const answer = await request.post("/api/kiosk/guest", { data: { code } });
  expect(await answer.json()).toEqual({ status: "known", name: "The Whitfields" });
  expect(asked).toEqual([{ authorization: expect.stringMatching(/^Bearer .+/), body: JSON.stringify({ code }) }]);

  await Kiosk.start(request, { templateId: (await layoutWith(request, 1)).id, guest: { code, name: "The Whitfields" } });
  const started = await snapshot(request);
  expect(started.session).toMatchObject({ guestName: "The Whitfields", tagged: true });
  // The snapshot is open to the whole Wi-Fi; the code is a credential.
  expect(JSON.stringify(started)).not.toContain(TOKEN);
});

test("nobody's code is unknown, and a gallery in trouble still lets the photos go with the code", async ({ request }) => {
  const code = `http://${host}/i/${TOKEN}`;
  const ask = async () => (await request.post("/api/kiosk/guest", { data: { code } })).json();
  reply = { status: 404, body: {} };
  expect(await ask()).toEqual({ status: "unknown" });
  reply = { status: 500, body: {} };
  expect(await ask()).toEqual({ status: "unavailable" });
  await Kiosk.start(request, { templateId: (await layoutWith(request, 1)).id, guest: { code, name: null } });
  expect((await snapshot(request)).session).toMatchObject({ guestName: null, tagged: true });
});

test("any other code is never asked about, nor taken", async ({ request }) => {
  for (const code of ["WIFI:S:marquee;T:WPA;P:hunter2;;", "https://elsewhere.example/i/x"]) {
    expect(await (await request.post("/api/kiosk/guest", { data: { code } })).json()).toEqual({ status: "unknown" });
  }
  expect(asked).toEqual([]);
  // The photos go untagged, whoever sends it.
  await Kiosk.start(request, { templateId: (await layoutWith(request, 1)).id, guest: { code: "https://elsewhere.example/i/x", name: "Nobody" } });
  expect((await snapshot(request)).session).toMatchObject({ guestName: null, tagged: false });
});
