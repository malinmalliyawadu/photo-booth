/**
 * The filters a guest can pick: one look for every photo in a session.
 *
 * The shots on disk stay exactly as the camera took them. The filter is
 * stored on the session and applied wherever the photos are drawn: by
 * the iPad app in Core Image, the browser as CSS (`Composite`) and the
 * compositor for the print and web JPEGs, through `applyLook`, which is
 * the same arithmetic. One definition, so the print matches what the
 * guest saw on the screen.
 */

export type FilterId = "colour" | "mono" | "vintage" | "faded" | "pop" | "crisp" | "golden" | "film" | "noir" | "dreamy" | "disposable";

/**
 * A look as adjustments on the camera's frame. `grayscale` and `sepia`
 * are blends from 0 (off) to 1; the rest are multipliers where 1 means
 * unchanged. Each is a CSS filter function of the same name, and
 * `applyLook` is each function's definition in the Filter Effects spec.
 */
export interface Look {
  grayscale: number;
  sepia: number;
  saturate: number;
  contrast: number;
  brightness: number;
  /** What the CSS functions have no word for, after them. */
  grade?: Grade;
  /** What depends on where in the photo a pixel is, over the colours and the props. */
  finish?: Finish;
}

type Rgb = readonly [number, number, number];

/** A film stock's colours: each part a curve per channel, in this order. */
export interface Grade {
  /** An S-curve: 0 is none, and past 0.5 the darkest tones go to black. */
  contrast: number;
  /** Where black and white land, per channel: raised blacks are a faded print's. */
  black: Rgb;
  white: Rgb;
  saturate: number;
  /** Added in the shadows and in the highlights, per channel, fading out towards the other end. */
  shadows: Rgb;
  highlights: Rgb;
}

/**
 * How much of each, from 0 to 1, drawn in this order over the photo as its
 * slot crops it, never mirrored with it. `glow` is the photo itself,
 * blurred by `GLOW_RADIUS` and screened over; the others are pictures
 * (`finishPicture`), the same files on the iPad, in the browser and on the
 * print: the light leak screened, the vignette and the grain laid on top.
 */
export interface Finish {
  glow?: number;
  leak?: number;
  vignette?: number;
  grain?: number;
}

export interface Filter {
  id: FilterId;
  /** What the tile says. */
  name: string;
  look: Look;
}

export const UNCHANGED: Look = { grayscale: 0, sepia: 0, saturate: 1, contrast: 1, brightness: 1 };

const PLAIN: Grade = { contrast: 0, black: [0, 0, 0], white: [1, 1, 1], saturate: 1, shadows: [0, 0, 0], highlights: [0, 0, 0] };

/** Every filter the booth knows, in the order the kiosk and admin show them. */
export const FILTERS: readonly Filter[] = [
  { id: "colour", name: "Colour", look: UNCHANGED },
  { id: "mono", name: "Black & white", look: { ...UNCHANGED, grayscale: 1, contrast: 1.08, brightness: 1.02 } },
  { id: "vintage", name: "Vintage", look: { ...UNCHANGED, sepia: 0.55, saturate: 1.1, contrast: 1.02, brightness: 1.04 } },
  { id: "faded", name: "Faded", look: { ...UNCHANGED, sepia: 0.15, saturate: 0.75, contrast: 0.88, brightness: 1.1 } },
  { id: "pop", name: "Pop", look: { ...UNCHANGED, saturate: 1.45, contrast: 1.12 } },
  {
    id: "crisp",
    name: "Crisp",
    look: { ...UNCHANGED, grade: { ...PLAIN, contrast: 0.45, saturate: 1.25, shadows: [-0.03, 0, 0.06], highlights: [0.03, 0.02, -0.01] } },
  },
  {
    id: "golden",
    name: "Golden hour",
    look: { ...UNCHANGED, grade: { ...PLAIN, contrast: 0.3, saturate: 1.12, shadows: [0.03, 0, -0.02], highlights: [0.09, 0.04, -0.09] }, finish: { vignette: 0.35 } },
  },
  {
    id: "film",
    name: "Film",
    look: {
      ...UNCHANGED,
      grade: { contrast: 0.45, black: [0.06, 0.06, 0.07], white: [0.98, 0.97, 0.92], saturate: 0.92, shadows: [-0.02, 0.02, 0.03], highlights: [0.05, 0.02, -0.03] },
      finish: { vignette: 0.3, grain: 0.15 },
    },
  },
  { id: "noir", name: "Noir", look: { ...UNCHANGED, grayscale: 1, brightness: 1.06, grade: { ...PLAIN, contrast: 0.6 }, finish: { vignette: 0.85, grain: 0.14 } } },
  {
    id: "dreamy",
    name: "Dreamy",
    look: {
      ...UNCHANGED,
      grade: { contrast: 0, black: [0.03, 0.02, 0.03], white: [1, 0.98, 0.99], saturate: 0.95, shadows: [0.02, 0, 0.03], highlights: [0.02, 0, 0] },
      finish: { glow: 0.5 },
    },
  },
  {
    id: "disposable",
    name: "Disposable",
    look: {
      ...UNCHANGED,
      brightness: 1.08,
      grade: { ...PLAIN, contrast: 0.55, saturate: 1.15, shadows: [0.02, 0, 0.05], highlights: [0.03, 0.02, -0.05] },
      finish: { leak: 0.95, vignette: 0.75, grain: 0.14 },
    },
  },
];

/** The ids in catalogue order, typed as a non-empty tuple for schema validators. */
export const FILTER_IDS = FILTERS.map((f) => f.id) as [FilterId, ...FilterId[]];

/** The camera's own colours: what a session gets when nobody chose. */
export const DEFAULT_FILTER: FilterId = "colour";

export function isFilterId(value: unknown): value is FilterId {
  return typeof value === "string" && FILTER_IDS.includes(value as FilterId);
}

export function filterById(id: FilterId): Filter {
  const filter = FILTERS.find((f) => f.id === id);
  if (!filter) throw new Error(`Unknown filter "${id}"`);
  return filter;
}

/** The id of a graded look's SVG filter, which the page has to hold (`svgSteps`). */
export function svgFilterId(id: FilterId): string {
  return `look-${id}`;
}

/**
 * The CSS `filter` value for a look, functions in a fixed order since
 * they compose left to right: the colour blends first, then the tone.
 * Unchanged parts are left out, and an unchanged look is `none`. A look
 * with a grade is an SVG filter instead. The finish is not in it.
 */
export function cssFilter(filter: FilterId | Look): string {
  const look = typeof filter === "string" ? filterById(filter).look : filter;
  if (look.grade) {
    if (typeof filter !== "string") throw new Error("only a filter in the catalogue has an SVG filter");
    return `url(#${svgFilterId(filter)})`;
  }
  const parts = [
    look.grayscale !== 0 && `grayscale(${look.grayscale})`,
    look.sepia !== 0 && `sepia(${look.sepia})`,
    look.saturate !== 1 && `saturate(${look.saturate})`,
    look.contrast !== 1 && `contrast(${look.contrast})`,
    look.brightness !== 1 && `brightness(${look.brightness})`,
  ].filter((p): p is string => typeof p === "string");
  return parts.length ? parts.join(" ") : "none";
}

/**
 * The filters the booth offers, from the stored setting: anything that
 * is not a filter is dropped, duplicates collapse, the order is the
 * catalogue's, and an empty choice means the camera's own colours, so
 * the kiosk always has one to use.
 */
export function offeredFilters(stored: readonly unknown[]): FilterId[] {
  const chosen = new Set(stored.filter(isFilterId));
  const offered = FILTER_IDS.filter((id) => chosen.has(id));
  return offered.length ? offered : [DEFAULT_FILTER];
}

/** The filter a session gets when the guest was not asked: the camera's colours if offered, else the first on offer. */
export function defaultFilter(offered: readonly FilterId[]): FilterId {
  return offered.includes(DEFAULT_FILTER) ? DEFAULT_FILTER : (offered[0] ?? DEFAULT_FILTER);
}

/**
 * One step of a look, as the Filter Effects spec defines the CSS
 * function: a 3 x 3 colour matrix (grayscale, sepia, saturate), or a
 * per-channel line `v * slope + intercept` (contrast, brightness), on
 * sRGB values from 0 to 1. A grade's curves are cubics, one per channel,
 * by their coefficients from the constant up: Core Image has a filter for
 * just that, and SVG draws them as tables.
 */
export type LookStep =
  | { kind: "matrix"; m: readonly [number, number, number, number, number, number, number, number, number] }
  | { kind: "linear"; slope: number; intercept: number }
  | { kind: "curve"; channels: readonly [Cubic, Cubic, Cubic] };

export type Cubic = readonly [number, number, number, number];

function gradeSteps(grade: Grade): LookStep[] {
  const k = grade.contrast;
  // v + 4k(v - 1/2)v(1 - v), which leaves black, middle grey and white alone, then stretched from black to white.
  const curve = (i: number): Cubic => {
    const by = grade.white[i]! - grade.black[i]!;
    return [grade.black[i]!, by * (1 - 2 * k), by * 6 * k, by * -4 * k];
  };
  // v + shadows(1 - v)² + highlights v²
  const tint = (i: number): Cubic => [grade.shadows[i]!, 1 - 2 * grade.shadows[i]!, grade.shadows[i]! + grade.highlights[i]!, 0];
  return [
    { kind: "curve", channels: [curve(0), curve(1), curve(2)] },
    ...lookSteps({ ...UNCHANGED, saturate: grade.saturate }),
    { kind: "curve", channels: [tint(0), tint(1), tint(2)] },
  ];
}

function cubic(c: Cubic, v: number): number {
  return clamp01(c[0] + v * (c[1] + v * (c[2] + v * c[3])));
}

/** A graded look's steps as SVG filter primitives: `feColorMatrix` values, or an `feComponentTransfer`'s tables. */
export function svgSteps(look: Look): ({ matrix: string } | { tables: [string, string, string] })[] {
  const list = (values: number[]) => values.map((v) => +v.toFixed(5)).join(" ");
  const table = (c: Cubic) => list(Array.from({ length: 65 }, (_, i) => cubic(c, i / 64)));
  return lookSteps(look).map((step) => {
    if (step.kind === "curve") return { tables: [table(step.channels[0]), table(step.channels[1]), table(step.channels[2])] };
    const m = step.kind === "matrix" ? step.m : [step.slope, 0, 0, 0, step.slope, 0, 0, 0, step.slope];
    const add = step.kind === "matrix" ? 0 : step.intercept;
    return { matrix: list([0, 1, 2].flatMap((row) => [...m.slice(row * 3, row * 3 + 3), 0, add]).concat([0, 0, 0, 1, 0])) };
  });
}

/** The steps of a look in the order `cssFilter` writes them, unchanged ones left out. */
export function lookSteps(look: Look): LookStep[] {
  const steps: LookStep[] = [];
  if (look.grayscale !== 0) {
    const a = 1 - clamp01(look.grayscale);
    steps.push({
      kind: "matrix",
      m: [
        0.2126 + 0.7874 * a, 0.7152 - 0.7152 * a, 0.0722 - 0.0722 * a,
        0.2126 - 0.2126 * a, 0.7152 + 0.2848 * a, 0.0722 - 0.0722 * a,
        0.2126 - 0.2126 * a, 0.7152 - 0.7152 * a, 0.0722 + 0.9278 * a,
      ],
    });
  }
  if (look.sepia !== 0) {
    const a = 1 - clamp01(look.sepia);
    steps.push({
      kind: "matrix",
      m: [
        0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a,
        0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a,
        0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a,
      ],
    });
  }
  if (look.saturate !== 1) {
    const s = Math.max(0, look.saturate);
    steps.push({
      kind: "matrix",
      m: [
        0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
      ],
    });
  }
  if (look.contrast !== 1) {
    const c = Math.max(0, look.contrast);
    steps.push({ kind: "linear", slope: c, intercept: 0.5 - 0.5 * c });
  }
  if (look.brightness !== 1) {
    steps.push({ kind: "linear", slope: Math.max(0, look.brightness), intercept: 0 });
  }
  if (look.grade) steps.push(...gradeSteps(look.grade));
  return steps;
}

/**
 * Applies a look to 8-bit sRGB pixels in place, the way a browser draws
 * the CSS filter: each step in turn, clamped to 0..1 after every one
 * (the spec's filter primitives clamp, and a saturated red pushed past
 * white by one step must not come back from it in the next), and back
 * to 8 bits by truncating, which is what Chromium does: measured on its
 * canvas, this lands within one level of it on every look (the tests
 * hold the numbers). `channels` is 3 or 4; alpha is left alone. The
 * finish is the renderer's own to draw, over this.
 */
export function applyLook(data: Uint8Array | Uint8ClampedArray, channels: 3 | 4, filter: FilterId | Look): void {
  const look = typeof filter === "string" ? filterById(filter).look : filter;
  const steps = lookSteps(look);
  if (steps.length === 0) return;
  if (data.length % channels !== 0) throw new Error(`${data.length} bytes is not a whole number of ${channels}-channel pixels`);
  for (let p = 0; p < data.length; p += channels) {
    let r = data[p]! / 255;
    let g = data[p + 1]! / 255;
    let b = data[p + 2]! / 255;
    for (const step of steps) {
      if (step.kind === "matrix") {
        const m = step.m;
        const nr = m[0] * r + m[1] * g + m[2] * b;
        const ng = m[3] * r + m[4] * g + m[5] * b;
        const nb = m[6] * r + m[7] * g + m[8] * b;
        r = clamp01(nr);
        g = clamp01(ng);
        b = clamp01(nb);
      } else if (step.kind === "curve") {
        r = cubic(step.channels[0], r);
        g = cubic(step.channels[1], g);
        b = cubic(step.channels[2], b);
      } else {
        r = clamp01(r * step.slope + step.intercept);
        g = clamp01(g * step.slope + step.intercept);
        b = clamp01(b * step.slope + step.intercept);
      }
    }
    data[p] = Math.floor(r * 255);
    data[p + 1] = Math.floor(g * 255);
    data[p + 2] = Math.floor(b * 255);
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** How far the glow spreads: the blur's standard deviation, as a share of the photo's longer side. */
export const GLOW_RADIUS = 0.018;

/** The pictures a finish is drawn with, kept in `packages/core/looks` (`pnpm looks`). */
export const FINISH_PICTURES = ["leak", "vignette", "grain"] as const;
export type FinishPicture = (typeof FINISH_PICTURES)[number];

/** Square, in pixels. The grain's is its fineness: this many specks along a photo's longer side. */
const PICTURE_SIZE: Record<FinishPicture, number> = { leak: 256, vignette: 256, grain: 768 };

/**
 * One of the pictures at full strength, as RGBA. The leak and the
 * vignette are stretched to the photo; the grain covers it, centred, so
 * its specks stay round.
 */
export function finishPicture(name: FinishPicture): { data: Uint8Array; size: number } {
  const size = PICTURE_SIZE[name];
  const data = new Uint8Array(size * size * 4);
  // The same grain every time it is made.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size - 0.5;
    const y = (Math.floor(i / size) + 0.5) / size - 0.5;
    let pixel: number[];
    if (name === "leak") {
      const k = Math.max(0, 1 - Math.hypot((x + 0.55) / 0.5, (y - 0.1) / 0.9)) ** 1.3;
      pixel = [k, k * 0.52, k * 0.16, 1];
    } else if (name === "vignette") {
      pixel = [0, 0, 0, clamp01((Math.hypot(x, y) - 0.25) * 1.8)];
    } else {
      const g = random() + random() - 1;
      const v = g > 0 ? 1 : 0;
      pixel = [v, v, v, Math.abs(g)];
    }
    for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(pixel[c]! * 255);
  }
  return { data, size };
}
