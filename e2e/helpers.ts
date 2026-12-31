import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type APIRequestContext, type APIResponse } from "@playwright/test";
import type { Face } from "@booth/core";
import type { Snapshot } from "@booth/db";
import sharp from "sharp";

/** The whole catalogue, as the booth offers it after a reset. */
export const ALL_FILTERS = ["colour", "mono", "vintage", "faded", "pop", "crisp", "golden", "film", "noir", "dreamy", "disposable"] as const;
export const ALL_PROPS = ["crown", "tiara", "flowers", "veil", "halo", "tophat", "cowboy", "partyhat", "bunny", "cat", "hearts", "shades", "specs", "mask", "moustache", "beard", "lips", "bowtie"] as const;

export async function snapshot(request: APIRequestContext): Promise<Snapshot> {
  const res = await request.get("/api/snapshot");
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as Snapshot;
}

/** Signs in to admin and returns nothing; the cookie lives on the context. */
export async function signInAdmin(request: APIRequestContext): Promise<void> {
  const res = await request.post("/api/admin/login", { data: { password: process.env.ADMIN_PASSWORD ?? "e2e-password" } });
  expect(res.ok(), "admin sign-in (is ADMIN_PASSWORD set?)").toBeTruthy();
}

/** Waits for the worker heartbeat, which is what proves the whole stack is up. */
export async function waitForWorker(request: APIRequestContext): Promise<void> {
  await expect
    .poll(
      async () => {
        const s = await snapshot(request);
        const seen = s.components.worker?.seenAt;
        return s.components.worker?.status === "ok" && seen !== undefined && Date.now() - new Date(seen).getTime() < 15_000;
      },
      { timeout: 30_000, message: "the worker never reported in" },
    )
    .toBe(true);
}

/** Leaves the booth idle: cancels an active session and resets the settings the tests touch. */
export async function resetBooth(request: APIRequestContext): Promise<void> {
  await signInAdmin(request);
  const s = await snapshot(request);
  if (s.session) await request.post(`/api/sessions/${s.session.id}/cancel`);
  await request.patch("/api/admin/booth", {
    data: {
      paused: false,
      cameraMode: "fake",
      countdownSeconds: 1,
      lockedTemplateId: null,
      paperLeft: 18,
      inkLeft: 36,
      filters: [...ALL_FILTERS],
      props: [...ALL_PROPS],
      guestCopyLimit: 1,
      poseIdeas: false,
    },
  });
}

/** The seeded layout with this many photos, each in a slot of its own. */
export async function layoutWith(request: APIRequestContext, shots: number) {
  const layout = (await snapshot(request)).templates.find((t) => t.active && t.shotCount === shots && t.slots.length === shots);
  expect(layout, `a seeded layout of ${shots}`).toBeDefined();
  return layout!;
}

type Session = NonNullable<Snapshot["session"]>;

/** Seven guests (NASA, public domain) and the faces a detector found in them, in the order they stand. */
export const CREW_SIZE = { width: 1600, height: 1280 };
const fixture = (name: string) => readFile(path.join(import.meta.dirname, "fixtures", name));
export const crewPhoto = () => fixture("crew.jpg");
export const crewFaces = async () => JSON.parse((await fixture("crew-faces.json")).toString()) as Face[];

/**
 * The iPad app's end of the booth: the requests it makes, in the order it
 * makes them, so these tests hold the API to what the app relies on. The
 * app's own screens are Swift and are not tested here.
 */
export class Kiosk {
  constructor(
    private readonly request: APIRequestContext,
    readonly id: string,
  ) {}

  static async start(request: APIRequestContext, body: { templateId: string; prop?: string; mix?: string[][]; poses?: string[]; guest?: { code: string; name: string | null } }): Promise<Kiosk> {
    const res = await request.post("/api/sessions", { data: body });
    expect(res.status(), await res.text()).toBe(201);
    return new Kiosk(request, ((await res.json()) as { id: string }).id);
  }

  /** A guest's button; the response, for the tests of what is refused. */
  post(command: string, data?: unknown): Promise<APIResponse> {
    return this.request.post(`/api/sessions/${this.id}/${command}`, data === undefined ? {} : { data });
  }

  async tap(command: string, data?: unknown): Promise<void> {
    const res = await this.post(command, data);
    expect(res.ok(), `${command}: ${await res.text()}`).toBeTruthy();
  }

  /** The session once it is in this phase, and at this photo. */
  async reaches(phase: Session["phase"], shot?: number): Promise<Session> {
    let session: Session | null = null;
    await expect
      .poll(
        async () => {
          session = (await snapshot(this.request)).session;
          return session && { id: session.id, phase: session.phase, ...(shot ? { shot: session.shot } : {}) };
        },
        { intervals: [100], message: `the session never reached ${phase}` },
      )
      .toEqual({ id: this.id, phase, ...(shot ? { shot } : {}) });
    return session!;
  }

  send(shot: number, jpeg: Buffer, faces?: unknown): Promise<APIResponse> {
    return this.request.put(`/api/sessions/${this.id}/shots/${shot}`, {
      headers: { "content-type": "image/jpeg", ...(faces === undefined ? {} : { "x-booth-faces": JSON.stringify(faces) }) },
      data: jpeg,
    });
  }

  /** Takes a photo as the iPad does: waits to be asked for it, then sends the frame and its faces. */
  async takes(shot: number, jpeg: Buffer, faces?: unknown): Promise<void> {
    await this.reaches("capturing", shot);
    const res = await this.send(shot, jpeg, faces);
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  /** "Print it": the session once the print has come out, or been skipped. */
  async prints(): Promise<Session> {
    await this.tap("accept");
    await this.reaches("delivering");
    await expect.poll(async () => (await snapshot(this.request)).session?.print).toMatch(/printed|skipped/);
    return (await snapshot(this.request)).session!;
  }

  /** "Done": the booth is ready for the next guest. */
  async done(): Promise<void> {
    await this.tap("finish");
    expect((await snapshot(this.request)).session).toBeNull();
  }
}

/** The decoded pixels of a JPEG the booth serves. */
export async function pixels(request: APIRequestContext, url: string) {
  const res = await request.get(url);
  expect(res.status(), url).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/jpeg");
  const { data, info } = await sharp(await res.body()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
