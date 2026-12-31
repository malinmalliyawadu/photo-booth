/**
 * What the iPad app takes from `packages/core`, as data: the looks, the
 * props and where they sit on a face, the pose ideas and the timings, so
 * the app and the controller read one catalogue. The parity cases
 * are core's own answers for the arithmetic the app has to repeat in
 * Swift; BoothKit's tests hold it to them.
 *
 * Pure: `make-ipad-assets.ts` writes the files, and the test beside this
 * one fails when a change in core has not been written out.
 */
import {
  FACES_HEADER,
  FACE_GRACE_MS,
  FILTERS,
  GLOW_RADIUS,
  GUEST_COPY_RESERVE,
  GUEST_COPY_WINDOW_MS,
  HEAD_SCALE,
  HEAD_SETTLE,
  KIOSK_IDLE_MS,
  MAX_FACES,
  POSES,
  PROPS,
  PROP_IDS,
  TIMEOUT_WARNING_MS,
  TURN_SLACK,
  TYPICAL_HEAD,
  VIEWS,
  copiesPaused,
  copyRefusal,
  coverCrop,
  energyLadder,
  faceCrop,
  guestCode,
  lookSteps,
  applyLook,
  placeProp,
  propFor,
  seatFaces,
  planPoses,
  printsPaused,
  sessionLink,
  timeoutWarning,
  trackFaces,
  viewfinderCrop,
  wearing,
  type CopyBooth,
  type CopySession,
  type Face,
  type PropId,
  type TrackedFace,
} from "../packages/core/src/index";

export function catalogue() {
  return {
    filters: FILTERS.map(({ id, name, look }) => ({
      id,
      name,
      look: {
        steps: lookSteps(look).map((step) =>
          step.kind === "curve"
            ? { curve: step.channels }
            : step.kind === "matrix"
              ? { matrix: step.m, add: 0 }
              : { matrix: [step.slope, 0, 0, 0, step.slope, 0, 0, 0, step.slope], add: step.intercept },
        ),
        finish: look.finish,
      },
    })),
    glowRadius: GLOW_RADIUS,
    // A model's pictures are square.
    props: PROPS.map(({ id, name, art, fit, model }) => ({ id, name, fit: model ?? fit, art: model ? { width: 1, height: 1 } : art && { width: art.width, height: art.height } })),
    views: VIEWS,
    poses: POSES,
    timings: {
      kioskIdleMs: KIOSK_IDLE_MS,
      timeoutWarningMs: TIMEOUT_WARNING_MS,
      faceGraceMs: FACE_GRACE_MS,
      copyWindowMs: GUEST_COPY_WINDOW_MS,
    },
    copyReserve: GUEST_COPY_RESERVE,
    maxFaces: MAX_FACES,
    head: { typical: TYPICAL_HEAD, scale: HEAD_SCALE, settle: HEAD_SETTLE },
    turnSlack: TURN_SLACK,
    facesHeader: FACES_HEADER,
  };
}

const LEVEL: Face = {
  box: { x: 0.4, y: 0.25, width: 0.1, height: 0.13 },
  eyes: [{ x: 0.43, y: 0.3 }, { x: 0.47, y: 0.3 }],
  nose: { x: 0.45, y: 0.33 },
  mouth: { x: 0.45, y: 0.36 },
  score: 0.9,
};
const TILTED: Face = {
  box: { x: 0.02, y: 0.05, width: 0.2, height: 0.22 },
  eyes: [{ x: 0.08, y: 0.1 }, { x: 0.15, y: 0.14 }],
  nose: { x: 0.11, y: 0.16 },
  mouth: { x: 0.1, y: 0.2 },
  score: 0.7,
};
/** A big head of hair on the level face, a bald one on the tilted, and one past what a hat goes to. */
const HAIRY: Face = { ...LEVEL, head: { width: 1.08, top: 0.7 } };
const BALD: Face = { ...TILTED, head: { width: 0.76, top: 0.53 } };
const HUGE: Face = { ...LEVEL, head: { width: 1.9, top: 1.3 } };
/** Turned heads: part way, further than there are pictures, and halfway between two of them. */
const TURNED: Face = { ...HAIRY, turn: { yaw: 17, pitch: -8 } };
const PROFILE: Face = { ...TILTED, turn: { yaw: -70, pitch: 34 } };
const BETWEEN: Face = { ...LEVEL, turn: { yaw: -3, pitch: 5 } };
const FRAMES = [
  { width: 4032, height: 3024 },
  { width: 1200, height: 1600 },
];

function moved(face: Face, dx: number, dy: number): Face {
  const p = (q: { x: number; y: number }) => ({ x: q.x + dx, y: q.y + dy });
  return { ...face, box: { ...face.box, ...p(face.box) }, eyes: [p(face.eyes[0]), p(face.eyes[1])], nose: p(face.nose), mouth: p(face.mouth) };
}

export function parity() {
  const slots = [
    { x: 0, y: 0, width: 660, height: 440, shot: 1 },
    { x: 0, y: 0, width: 400, height: 900, shot: 1 },
    { x: 0, y: 0, width: 500, height: 500, shot: 2 },
  ];

  const steps: { at: number; detected: Face[] }[] = [
    { at: 0, detected: [LEVEL] },
    { at: 50, detected: [moved(LEVEL, 0.001, 0), TILTED] },
    { at: 100, detected: [moved(LEVEL, 0.03, 0.01)] },
    { at: 440, detected: [moved(HAIRY, 0.03, 0.01)] },
    { at: 450, detected: [moved(LEVEL, 0.03, 0.01)] },
    { at: 455, detected: [{ ...moved(LEVEL, 0.03, 0.01), turn: { yaw: 10, pitch: 4 } }] },
    { at: 456, detected: [{ ...moved(LEVEL, 0.03, 0.01), turn: { yaw: 11.5, pitch: -3 } }] },
    { at: 457, detected: [moved(LEVEL, 0.03, 0.01)] },
    { at: 460, detected: [] },
    { at: 900, detected: [LEVEL] },
  ];
  let id = 0;
  let followed: TrackedFace[] = [];
  const tracking = steps.map((s) => {
    followed = trackFaces(followed, s.detected, s.at, () => ++id);
    return { ...s, tracked: followed };
  });

  const now = "2026-10-08T10:00:00.000Z";
  const booth: CopyBooth = { guestCopyLimit: 1, paperLeft: 10, inkLeft: 10, pendingPrints: 0, printerDown: false };
  const session: CopySession = { phase: "done", composed: true, deleted: false, createdAt: "2026-10-08T08:00:00.000Z", guestCopies: 0 };
  const copies = [
    { booth, session },
    { booth: { ...booth, guestCopyLimit: 0 }, session },
    { booth, session: { ...session, guestCopies: 1 } },
    { booth: { ...booth, guestCopyLimit: 3 }, session: { ...session, guestCopies: 3 } },
    { booth, session: { ...session, createdAt: "2026-10-07T09:59:59.000Z" } },
    { booth, session: { ...session, composed: false } },
    { booth, session: { ...session, phase: "failed" as const } },
    { booth: { ...booth, printerDown: true }, session },
    { booth: { ...booth, paperLeft: 0 }, session },
    { booth: { ...booth, inkLeft: 4, pendingPrints: 2 }, session },
  ];

  const pixels = [
    [0, 0, 0],
    [255, 255, 255],
    [128, 128, 128],
    [220, 40, 30],
    [30, 200, 90],
    [12, 60, 240],
    [214, 170, 140],
  ];

  return {
    coverCrop: FRAMES.flatMap((frame) => slots.map((slot) => ({ frame, slot, crop: coverCrop(frame, slot) }))),
    viewfinder: FRAMES.flatMap((frame) => [1, 2, 3].map((shot) => ({ frame, slots, shot, crop: viewfinderCrop(frame, slots, shot) }))),
    placement: FRAMES.flatMap((frame) =>
      [LEVEL, TILTED, HAIRY, BALD, HUGE, TURNED, PROFILE, BETWEEN].flatMap((face) => PROP_IDS.map((prop) => ({ frame, face, prop, placed: placeProp(face, prop, frame) }))),
    ),
    seating: [
      { followed: tracking[2]!.tracked, faces: [TILTED, moved(LEVEL, 0.02, 0), moved(LEVEL, 0.3, 0)] },
      { followed: tracking[1]!.tracked, faces: [moved(LEVEL, -0.3, 0), LEVEL] },
      { followed: tracking[4]!.tracked, faces: [BALD, moved(LEVEL, 0.03, 0)] },
      { followed: [], faces: [TILTED, HAIRY] },
    ].map((c) => ({ ...c, seated: seatFaces(c.faces, c.followed) })),
    wearing: [undefined, 0, 1, 2, 5].flatMap((seat) =>
      [1, 2, 3].flatMap((shot) =>
        [{ prop: "mix" as const, mix: [["shades", "crown", "veil"], ["veil", "shades", "crown"]] as PropId[][] }, { prop: "beard" as const, mix: null }].map((worn) => {
          return { ...worn, seat: seat ?? null, index: 1, shot, wears: propFor(wearing(worn, shot), { seat }, 1) };
        }),
      ),
    ),
    faceCrop: FRAMES.flatMap((frame) => [LEVEL, TILTED].map((face) => ({ frame, face, aspect: 4 / 3, crop: faceCrop(face, frame, 4 / 3) }))),
    looks: FILTERS.map(({ id }) => ({
      id,
      pixels: pixels.map((before) => {
        const after = Uint8Array.from(before);
        applyLook(after, 3, id);
        return { before, after: [...after] };
      }),
    })),
    tracking,
    ladders: [1, 2, 3, 4, 6].map((shots) => ({ shots, ladder: energyLadder(shots) })),
    poses: [null, 1, 2, 3].flatMap((people) => [1, 3, 4].flatMap((shots) => [0, 0.5, 0.999].map((random) => ({ people, shots, random, plan: planPoses(shots, people, () => random) })))),
    copies: copies.map((c) => ({ ...c, now, refusal: copyRefusal(c.booth, c.session, new Date(now)), paused: copiesPaused(c.booth), printsPaused: printsPaused(c.booth) !== null })),
    timeouts: [
      { phase: "review" as const, timeoutAt: "2026-10-08T10:00:16.000Z" },
      { phase: "review" as const, timeoutAt: "2026-10-08T10:00:14.200Z" },
      { phase: "delivering" as const, timeoutAt: "2026-10-08T09:59:59.000Z" },
      { phase: "composing" as const, timeoutAt: "2026-10-08T10:00:05.000Z" },
      { phase: "review" as const, timeoutAt: null },
    ].map((state) => ({ ...state, now, left: timeoutWarning(state, new Date(now)) })),
    codes: [
      ["https://wedding.example/i/abc", "wedding.example"],
      ["  https://wedding.example/i/abc \n", "wedding.example"],
      ["https://WEDDING.example/i/abc", "wedding.example"],
      ["https://wedding.example:443/i/abc", "wedding.example"],
      ["http://localhost:3999/i/abc", "localhost:3999"],
      ["http://localhost/i/abc", "localhost:3999"],
      ["https://evil.example/wedding.example", "wedding.example"],
      ["https://wedding.example@evil.example/", "wedding.example"],
      ["WIFI:S:venue;T:WPA;P:secret;;", "wedding.example"],
      ["wedding.example/i/abc", "wedding.example"],
      ["ftp://wedding.example/i/abc", "wedding.example"],
      ["", "wedding.example"],
      [`https://wedding.example/${"a".repeat(600)}`, "wedding.example"],
    ].map(([text, host]) => ({ text: text!, host: host!, code: guestCode(text!, host!) })),
    links: ["https://wedding.example/i/booth/{id}", "https://wedding.example/i/booth/", "https://wedding.example/i/booth"].map((template) => ({
      template,
      id: "abc123",
      link: sessionLink(template, "abc123"),
    })),
  };
}

export const toJson = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`;
