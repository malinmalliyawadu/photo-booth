import { describe, expect, it } from "vitest";
import {
  FACE_GRACE_MS,
  MAX_FACES,
  blendFaces,
  faceAxes,
  facesFromDetections,
  parseFaces,
  seatFaces,
  trackFaces,
  type DetectedFace,
  type Face,
  type TrackedFace,
} from "./faces";

/**
 * What MediaPipe's full-range detector returned for the portrait of
 * Sally Ride (NASA, public domain), given a 640 × 800 copy: the box in
 * that copy's pixels, the keypoints as fractions, the subject's right
 * eye (on the image's left) first.
 */
const SALLY: DetectedFace = {
  boundingBox: { originX: 243, originY: 197, width: 176, height: 176 },
  keypoints: [
    { x: 0.461, y: 0.317 },
    { x: 0.577, y: 0.323 },
    { x: 0.519, y: 0.371 },
    { x: 0.515, y: 0.411 },
    { x: 0.392, y: 0.336 },
    { x: 0.639, y: 0.347 },
  ],
  categories: [{ score: 0.92 }],
};

const FACE: Face = {
  box: { x: 0.4, y: 0.25, width: 0.2, height: 0.16 },
  eyes: [
    { x: 0.46, y: 0.3 },
    { x: 0.54, y: 0.3 },
  ],
  nose: { x: 0.5, y: 0.34 },
  mouth: { x: 0.5, y: 0.38 },
  score: 0.9,
};

function at(face: Face, dx: number, dy = 0): Face {
  const move = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...face,
    box: { ...face.box, x: face.box.x + dx, y: face.box.y + dy },
    eyes: [move(face.eyes[0]), move(face.eyes[1])],
    nose: move(face.nose),
    mouth: move(face.mouth),
  };
}

describe("facesFromDetections", () => {
  it("turns the box into fractions and keeps the eyes, nose and mouth", () => {
    const [face] = facesFromDetections([SALLY], { width: 640, height: 800 });
    expect(face).toEqual({
      box: { x: 0.3797, y: 0.2463, width: 0.275, height: 0.22 },
      eyes: [
        { x: 0.461, y: 0.317 },
        { x: 0.577, y: 0.323 },
      ],
      nose: { x: 0.519, y: 0.371 },
      mouth: { x: 0.515, y: 0.411 },
      score: 0.92,
    });
  });

  it("puts the eye on the frame's left first, whichever the detector names first", () => {
    const swapped = { ...SALLY, keypoints: [SALLY.keypoints[1]!, SALLY.keypoints[0]!, ...SALLY.keypoints.slice(2)] };
    const [face] = facesFromDetections([swapped], { width: 640, height: 800 });
    expect(face!.eyes[0].x).toBeLessThan(face!.eyes[1].x);
  });

  it("skips a detection with no box or too few keypoints", () => {
    const boxless: DetectedFace = { keypoints: SALLY.keypoints, categories: SALLY.categories };
    expect(facesFromDetections([boxless, { ...SALLY, keypoints: SALLY.keypoints.slice(0, 3) }], { width: 640, height: 800 })).toEqual([]);
  });

  it("keeps the most certain faces, in reading order", () => {
    const shifted = (dx: number, score: number): DetectedFace => ({
      boundingBox: { ...SALLY.boundingBox!, originX: SALLY.boundingBox!.originX + dx * 640 },
      keypoints: SALLY.keypoints.map((k) => ({ x: k.x + dx, y: k.y })),
      categories: [{ score }],
    });
    const many = Array.from({ length: MAX_FACES + 3 }, (_, i) => shifted(i * 0.01, i < 3 ? 0.5 : 0.9));
    const faces = facesFromDetections(many.reverse(), { width: 640, height: 800 });
    expect(faces).toHaveLength(MAX_FACES);
    expect(faces.every((f) => f.score === 0.9)).toBe(true);
    expect(faces.map((f) => f.box.x)).toEqual([...faces.map((f) => f.box.x)].sort((a, b) => a - b));
  });

  it("finds nothing in an empty image", () => {
    expect(facesFromDetections([SALLY], { width: 0, height: 0 })).toEqual([]);
  });
});

describe("parseFaces", () => {
  it("accepts what facesFromDetections makes", () => {
    const faces = facesFromDetections([SALLY], { width: 640, height: 800 });
    expect(parseFaces(JSON.parse(JSON.stringify(faces)))).toEqual(faces);
    expect(parseFaces([])).toEqual([]);
  });

  it("allows a keypoint a little outside the frame, for a face cut off at its edge", () => {
    expect(parseFaces([at(FACE, -0.5)])).toHaveLength(1);
  });

  it("refuses anything else", () => {
    expect(parseFaces(null)).toBeNull();
    expect(parseFaces({})).toBeNull();
    expect(parseFaces(Array.from({ length: MAX_FACES + 1 }, () => FACE))).toBeNull();
    expect(parseFaces([{ ...FACE, score: 2 }])).toBeNull();
    expect(parseFaces([{ ...FACE, box: { ...FACE.box, width: 0 } }])).toBeNull();
    expect(parseFaces([{ ...FACE, nose: { x: Number.NaN, y: 0 } }])).toBeNull();
    expect(parseFaces([{ ...FACE, mouth: { x: 3, y: 0 } }])).toBeNull();
    expect(parseFaces([{ ...FACE, eyes: [FACE.eyes[0]] }])).toBeNull();
  });

  it("drops fields it does not know", () => {
    const [face] = parseFaces([{ ...FACE, extra: true, nose: { ...FACE.nose, z: 1 } }])!;
    expect(face).toEqual(FACE);
  });
});

describe("faceAxes", () => {
  it("is the middle of the eyes, the eye line's angle and the box's width, in pixels", () => {
    const axes = faceAxes(FACE, { width: 1000, height: 500 });
    expect(axes.x).toBeCloseTo(500);
    expect(axes.y).toBeCloseTo(150);
    expect(axes.angle).toBeCloseTo(0);
    expect(axes.size).toBeCloseTo(200);
  });

  it("measures the angle in pixels, so a frame's shape does not skew it", () => {
    // 0.1 across and 0.1 down is 45° on a square frame and less on a wide one.
    const tilted: Face = { ...FACE, eyes: [{ x: 0.4, y: 0.3 }, { x: 0.5, y: 0.4 }] };
    expect(faceAxes(tilted, { width: 1000, height: 1000 }).angle).toBeCloseTo(Math.PI / 4);
    expect(faceAxes(tilted, { width: 2000, height: 1000 }).angle).toBeCloseTo(Math.atan2(100, 200));
  });
});

describe("trackFaces", () => {
  const ids = () => {
    let n = 0;
    return () => ++n;
  };

  it("follows a face from frame to frame under one id", () => {
    const next = ids();
    const first = trackFaces([], [FACE], 0, next);
    const second = trackFaces(first, [at(FACE, 0.001)], 50, next);
    expect(second.map((t) => t.id)).toEqual(first.map((t) => t.id));
  });

  it("smooths the detector's jitter on a still face, and keeps up with a face that moves", () => {
    const next = ids();
    const start = trackFaces([], [FACE], 0, next);
    const jitter = trackFaces(start, [at(FACE, 0.003)], 50, next)[0]!;
    expect(jitter.face.box.x - FACE.box.x).toBeCloseTo(0.001);
    const moved = trackFaces(start, [at(FACE, 0.1)], 50, next)[0]!;
    expect(moved.face.box.x).toBeCloseTo(FACE.box.x + 0.1);
  });

  it("gives two faces two ids and matches each to its nearest", () => {
    const next = ids();
    const left = FACE;
    const right = at(FACE, 0.4);
    const first = trackFaces([], [left, right], 0, next);
    const second = trackFaces(first, [at(right, 0.01), at(left, -0.01)], 50, next);
    const byId = new Map(second.map((t) => [t.id, t.face.box.x]));
    expect(byId.get(first[0]!.id)!).toBeLessThan(FACE.box.x);
    expect(byId.get(first[1]!.id)!).toBeGreaterThan(FACE.box.x + 0.4);
  });

  it("treats a face further than its width from every followed one as new", () => {
    const next = ids();
    const first = trackFaces([], [FACE], 0, next);
    const jumped = trackFaces(first, [at(FACE, 0.3)], 50, next);
    expect(jumped.map((t) => t.id)).toEqual([1, 2]);
  });

  it("keeps a lost face for a moment, then lets it go", () => {
    const next = ids();
    const seen: TrackedFace[] = trackFaces([], [FACE], 0, next);
    expect(trackFaces(seen, [], FACE_GRACE_MS - 1, next)).toEqual(seen);
    expect(trackFaces(seen, [], FACE_GRACE_MS, next)).toEqual([]);
  });
});

describe("seats", () => {
  const ids = () => {
    let n = 0;
    return () => ++n;
  };
  const left = at(FACE, -0.3);
  const right = at(FACE, 0.3);

  it("seats the guests from the frame's left, and keeps them there as they cross", () => {
    const next = ids();
    let followed = trackFaces([], [left, FACE, right], 0, next);
    expect(followed.map((t) => t.seat)).toEqual([0, 1, 2]);
    // The first two change places, a step at a time and one nearer the camera's top.
    for (let n = 1; n <= 10; n++) {
      const found = [at(left, 0.03 * n, -0.2 * Math.sin((n * Math.PI) / 10)), at(FACE, -0.03 * n, 0.2 * Math.sin((n * Math.PI) / 10)), right];
      followed = trackFaces(followed, found.sort((a, b) => a.box.x - b.box.x), n * 50, next);
    }
    const seated = seatFaces([left, FACE, right], followed);
    expect(seated.map((f) => f.seat)).toEqual([1, 0, 2]);
  });

  it("gives a guest who looked away their own seat back, and moves nobody else", () => {
    const next = ids();
    const all = trackFaces([], [left, FACE, right], 0, next);
    const without = trackFaces(all, [left, right], 1000, next);
    expect(without.map((t) => t.seat)).toEqual([0, 2]);
    const back = trackFaces(without, [left, FACE, right], 1050, next);
    expect(back.find((t) => t.face.box.x === FACE.box.x)?.seat).toBe(1);
  });

  it("does not hand a seat to someone new while its guest is only missed for a moment", () => {
    const next = ids();
    const first = trackFaces([], [left], 0, next);
    expect(trackFaces(first, [right], 50, next).map((t) => t.seat)).toEqual([0, 1]);
  });

  it("seats a photo's faces by who was followed there, and the rest in what is free", () => {
    const next = ids();
    const followed = trackFaces(trackFaces([], [FACE], 0, next), [FACE, right], 50, next);
    expect(seatFaces([left, at(FACE, 0.02), right], followed).map((f) => f.seat)).toEqual([2, 0, 1]);
    expect(seatFaces([left, FACE, right], []).map((f) => f.seat)).toEqual([0, 1, 2]);
  });

  it("travel with the photo, and one that makes no sense costs only itself", () => {
    expect(parseFaces([{ ...FACE, seat: 3 }])).toEqual([{ ...FACE, seat: 3 }]);
    for (const seat of [-1, 1.5, "2", 1e9, null]) expect(parseFaces([{ ...FACE, seat }])).toEqual([FACE]);
  });
});

describe("heads", () => {
  const head = { width: 1.11, top: 0.72 };

  it("travel with the photo, and one that makes no sense costs only itself", () => {
    expect(parseFaces([{ ...FACE, head: { ...head, extra: 1 } }])).toEqual([{ ...FACE, head }]);
    for (const bad of [null, 1, {}, { width: 1 }, { width: 0, top: 0.6 }, { width: 1, top: 50 }, { width: "1", top: 1 }]) {
      expect(parseFaces([{ ...FACE, head: bad }])).toEqual([FACE]);
    }
  });

  it("settle slowly from a typical one, however far the face moved, and outlast a look that says nothing", () => {
    const first = blendFaces(FACE, { ...at(FACE, 0.2), head }, 1).head!;
    expect(first.width).toBeCloseTo(0.97 + 0.14 * 0.3);
    expect(first.top).toBeCloseTo(0.66 + 0.06 * 0.3);
    expect(blendFaces({ ...FACE, head }, FACE, 1).head).toEqual(head);
    expect(blendFaces(FACE, FACE, 1)).not.toHaveProperty("head");
  });

  it("print as the guest was followed, or as the photo has it when they were not", () => {
    const followed = trackFaces([], [{ ...FACE, head }], 0, () => 1);
    const other = { width: 0.8, top: 0.5 };
    expect(seatFaces([{ ...FACE, head: other }], followed)[0]!.head).toEqual(head);
    expect(seatFaces([{ ...FACE, head: other }], [])[0]!.head).toEqual(other);
    expect(seatFaces([FACE], [])[0]).not.toHaveProperty("head");
  });
});

describe("blendFaces", () => {
  it("moves every point the same share of the way", () => {
    const halfway = blendFaces(FACE, at(FACE, 0.2, 0.1), 0.5);
    expect(halfway.box.x).toBeCloseTo(FACE.box.x + 0.1);
    expect(halfway.mouth.y).toBeCloseTo(FACE.mouth.y + 0.05);
    expect(halfway.eyes[1].x).toBeCloseTo(FACE.eyes[1].x + 0.1);
  });
});
