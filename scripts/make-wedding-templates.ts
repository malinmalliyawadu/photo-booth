/**
 * Draws the wedding's four layouts into templates/, beside the generic
 * placeholders: the prints are the invitation's stationery with the
 * evening's photos in it. Same paper, same ink, same brass, the same
 * two founts (Marcellus for the names, EB Garamond italic for the
 * ampersand and the venue), the invitation's watercolour roses on its
 * washed sheet for two of them and its engraved brass line for the
 * other two, and its wax seal at the foot of the strips.
 *
 * The roses are licensed stock artwork that lives in the wedding
 * planner's repo (`src/assets/florals`), so this script reads them from
 * that checkout rather than keeping a second copy here; only the
 * flattened layouts are committed. Point WEDDING_PLANNER_DIR at it if it
 * is not at ~/Projects/wedding-planner.
 *
 * Every word is drawn as glyph outlines from the font files in
 * scripts/fonts, so the PNGs come out the same on any machine and no
 * font has to be installed for librsvg to find.
 *
 *   pnpm templates:wedding
 *
 * A changed PNG reaches fresh databases only (see the README): bump the
 * file's number or name when redrawing one the booth already loaded.
 */
import { readFileSync } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as fontkit from "fontkit";
import sharp, { type OverlayOptions } from "sharp";
import { detectSlots, type Rgba } from "../packages/core/src/template";

const ROOT = path.resolve(import.meta.dirname, "..");
const TEMPLATES = path.join(ROOT, "templates");
const FONTS = path.join(import.meta.dirname, "fonts");
const PLANNER = process.env.WEDDING_PLANNER_DIR ?? path.join(os.homedir(), "Projects/wedding-planner");
const FLORALS = path.join(PLANNER, "src/assets/florals");

/** The postcard at 300 dpi, landscape; portrait layouts swap the two. */
const LONG = 1748;
const SHORT = 1181;
const MAGENTA = "#FF00FF";

/* The invitation's colours, from the wedding planner's globals.css. */
const PAPER = "#f6f3ec";
const INK = "#212b25";
const INK_SOFT = "#4e5952";
const BRASS = "#7a5d24";
const SAGE = "#6d8877";
const ROSE = "#a8737d";
const BLUSH = "#fbe7d9";
const BLUSH_SOFT = "#fdf2e9";
const BLUSH_DEEP = "#f6dbc8";
const BLUSH_GREEN = "#eef0e4";
const WAX = "#6f3742";
const WAX_LIT = "#9a545f";
const WAX_SHADOW = "#431f27";

const NAMES = { a: "RU", b: "MALIN" };
const DATE = "20 · 03 · 2027";
const VENUE = "Pencarrow Lodge";

type Rect = { x: number; y: number; w: number; h: number };
const n2 = (n: number) => n.toFixed(2);

// ---------------------------------------------------------------------------
// Type, as outlines
// ---------------------------------------------------------------------------

/** Parsed with `create`, which fontkit declares for every platform (its `openSync` is typed for Node resolution only). */
function openFont(file: string): fontkit.Font {
  const font = fontkit.create(readFileSync(path.join(FONTS, file)));
  if (!("layout" in font)) throw new Error(`${file} is a collection, not one font`);
  return font;
}

const MARCELLUS = openFont("Marcellus-Regular.ttf");
const GARAMOND_ITALIC = openFont("EBGaramond-Italic-latin.woff2");

type Run = {
  font: fontkit.Font;
  text: string;
  size: number;
  fill: string;
  /** Letter-spacing in ems, between glyphs only (never after the last). */
  tracking?: number;
};

type SetRun = {
  svg: string;
  width: number;
  /** Ink above and below the baseline, in pixels: cap height for caps, the glyphs' own bounds otherwise. */
  above: number;
  below: number;
};

/** Lays one run out with the font's own kerning, as paths starting at x = 0 on the baseline. */
function setRun(run: Run): SetRun {
  const scale = run.size / run.font.unitsPerEm;
  const tracking = (run.tracking ?? 0) * run.size;
  const laid = run.font.layout(run.text);
  let x = 0;
  let above = 0;
  let below = 0;
  const paths: string[] = [];
  laid.glyphs.forEach((glyph, i) => {
    const pos = laid.positions[i]!;
    const d = glyph.path.toSVG();
    if (d) {
      const gx = x + pos.xOffset * scale;
      const gy = -pos.yOffset * scale;
      paths.push(`<path transform="translate(${n2(gx)} ${n2(gy)}) scale(${scale} ${-scale})" d="${d}"/>`);
      above = Math.max(above, glyph.bbox.maxY * scale);
      below = Math.max(below, -glyph.bbox.minY * scale);
    }
    x += pos.xAdvance * scale;
    if (i < laid.glyphs.length - 1) x += tracking;
  });
  return { svg: `<g fill="${run.fill}">${paths.join("")}</g>`, width: x, above, below };
}

type Line = { svg: string; width: number; left: number; above: number; below: number };

/**
 * Sets runs side by side on one baseline, `gap` pixels apart, anchored
 * at x like SVG's text-anchor. The ampersand between the names is the
 * reason for runs: an engraver takes it from a different fount.
 */
function line(runs: Run[], x: number, baseline: number, anchor: "start" | "middle" | "end" = "middle", gap = 0): Line {
  const set = runs.map(setRun);
  const width = set.reduce((sum, r) => sum + r.width, 0) + gap * (set.length - 1);
  const left = anchor === "start" ? x : anchor === "middle" ? x - width / 2 : x - width;
  let cursor = left;
  const parts = set.map((r) => {
    const part = `<g transform="translate(${n2(cursor)} ${n2(baseline)})">${r.svg}</g>`;
    cursor += r.width + gap;
    return part;
  });
  return {
    svg: parts.join(""),
    width,
    left,
    above: Math.max(...set.map((r) => r.above)),
    below: Math.max(...set.map((r) => r.below)),
  };
}

const caps = (text: string, size: number, fill = INK, tracking = 0.12): Run => ({ font: MARCELLUS, text, size, fill, tracking });
const ampersand = (size: number): Run => ({ font: GARAMOND_ITALIC, text: "&", size, fill: BRASS });
const italic = (text: string, size: number, fill = INK_SOFT): Run => ({ font: GARAMOND_ITALIC, text, size, fill });

// ---------------------------------------------------------------------------
// The invitation's drawn ornament
// ---------------------------------------------------------------------------

/*
 * The sprig, from the wedding planner's `(public)/sprig.tsx`: a stalk,
 * five almond leaves, a curled tendril and three seeds, drawn facing
 * left in a 34-unit-high box and mirrored about the centre. Its strokes
 * were set for ~120 px on a screen; scaled 3x on the print they are
 * 0.3 mm, which is what a fine engraved line is on a card.
 */
const SPRIG_H = 34;
const SPRIG_LEAVES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [52.5, 16.6, 46.8, 10.4, 2.05],
  [46.5, 16.1, 42.4, 22.6, 1.95],
  [39.5, 14.5, 34.0, 8.5, 1.9],
  [34.5, 14.2, 30.4, 20.4, 1.75],
  [27.5, 14.3, 22.6, 9.4, 1.55],
];
const SPRIG_SEEDS: ReadonlyArray<readonly [number, number, number]> = [
  [56.2, 19.1, 1.0],
  [49.6, 19.8, 0.9],
  [43.4, 11.6, 0.85],
];
const SPRIG_STALK = "M 59 17 C 48.5 17.2 40.5 13.6 30.5 14.3 C 24.5 14.7 19.4 13.1 16.8 10.5";
const SPRIG_TENDRIL = "M 16.8 10.5 C 15.2 8.7 16.6 6.4 18.5 7.1 C 20.1 7.7 19.9 10.1 18.0 10.6";

function leaf(bx: number, by: number, tx: number, ty: number, width: number): string {
  const mx = (bx + tx) / 2;
  const my = (by + ty) / 2;
  const length = Math.hypot(tx - bx, ty - by) || 1;
  const nx = -(ty - by) / length;
  const ny = (tx - bx) / length;
  return `M ${n2(bx)} ${n2(by)} Q ${n2(mx + nx * width)} ${n2(my + ny * width)} ${n2(tx)} ${n2(ty)} Q ${n2(mx - nx * width)} ${n2(my - ny * width)} ${n2(bx)} ${n2(by)}`;
}

function sprigHalf(color: string): string {
  return `<g fill="none" stroke="${color}" stroke-linecap="round">
    <path d="${SPRIG_STALK}" stroke-width="1.15"/>
    <path d="${SPRIG_TENDRIL}" stroke-width="0.95"/>
    ${SPRIG_LEAVES.map((l) => `<path d="${leaf(...l)}" stroke-width="1.05"/>`).join("")}
    ${SPRIG_SEEDS.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="none"/>`).join("")}
  </g>`;
}

/**
 * The sprig centred on (cx, cy), `scale` times its drawn size. `heart`
 * is drawn in the 24-unit box at its centre: the lozenge when there is
 * none, and the halves open from 120 to 144 units to make room for one.
 */
function sprig(cx: number, cy: number, scale: number, color = BRASS, heart?: string): { svg: string; width: number } {
  const width = heart ? 144 : 120;
  const mid = width / 2;
  const centre = heart
    ? `<g transform="translate(${mid - 12} ${SPRIG_H / 2 - 12})">${heart}</g>`
    : `<rect x="${mid - 1.6}" y="${SPRIG_H / 2 - 1.6}" width="3.2" height="3.2" transform="rotate(45 ${mid} ${SPRIG_H / 2})" fill="${color}"/>`;
  const svg = `<g transform="translate(${n2(cx - mid * scale)} ${n2(cy - (SPRIG_H / 2) * scale)}) scale(${scale})">
    ${sprigHalf(color)}
    <g transform="translate(${width} 0) scale(-1 1)">${sprigHalf(color)}</g>
    ${centre}
  </g>`;
  return { svg, width: width * scale };
}

/**
 * The duogram's idea, as the app icon draws it: two bands interlocked,
 * side A's in sage and side B's in rose, woven so that neither lies on
 * top of the other (sage crosses over at the top, rose at the bottom).
 * In the sprig's 24-unit box.
 */
function rings(weight = 1.25): string {
  // The icon's geometry (32 units, r 7.4, centres 8.8 apart) brought down to the motif box.
  const k = 24 / 32;
  const r = 7.4 * k;
  const ax = 11.6 * k;
  const bx = 20.4 * k;
  const cy = 12;
  // Where the two circles cross, and sage's arc between them over the top.
  const half = (bx - ax) / 2;
  const rise = Math.sqrt(r * r - half * half);
  const mx = (ax + bx) / 2;
  return `<g fill="none" stroke-width="${weight}">
    <circle cx="${n2(ax)}" cy="${cy}" r="${n2(r)}" stroke="${SAGE}"/>
    <circle cx="${n2(bx)}" cy="${cy}" r="${n2(r)}" stroke="${ROSE}"/>
    <path d="M ${n2(mx)} ${n2(cy - rise)} A ${n2(r)} ${n2(r)} 0 0 1 ${n2(bx - r * 0.35)} ${n2(cy - r * 0.94)}" stroke="${SAGE}"/>
    <path d="M ${n2(mx - 0.9)} ${n2(cy - rise + 0.25)} A ${n2(r)} ${n2(r)} 0 0 1 ${n2(mx + 1.4)} ${n2(cy - rise - 0.3)}" stroke="${SAGE}"/>
  </g>`;
}

/*
 * The wax seal, from the wedding planner's `wax-seal.tsx`: a blot that
 * squeezed out further on one side, a die pressed off-centre, and the
 * lighting inverted between the dome and the recess so it reads as wax
 * and not a sticker. Unbroken here: on the invitation it is broken
 * open, and this is the one the couple kept.
 */
const SEAL_RADII = [1.0, 0.94, 1.05, 0.92, 1.04, 0.97, 1.07, 0.93, 1.0, 1.06, 0.95, 1.02].map((f) => f * 76);

function blotPath(scale = 1): string {
  const count = SEAL_RADII.length;
  const vertex = (i: number): [number, number] => {
    const angle = ((i % count) / count) * Math.PI * 2 - Math.PI / 2;
    const radius = SEAL_RADII[i % count]! * scale;
    return [100 + Math.cos(angle) * radius, 100 + Math.sin(angle) * radius];
  };
  const midpoint = (i: number): [number, number] => {
    const [x1, y1] = vertex(i);
    const [x2, y2] = vertex(i + 1);
    return [(x1 + x2) / 2, (y1 + y2) / 2];
  };
  const [sx, sy] = midpoint(count - 1);
  let d = `M ${n2(sx)} ${n2(sy)}`;
  for (let i = 0; i < count; i++) {
    const [cx, cy] = vertex(i);
    const [mx, my] = midpoint(i);
    d += ` Q ${n2(cx)} ${n2(cy)} ${n2(mx)} ${n2(my)}`;
  }
  return `${d} Z`;
}

/** The seal centred on (cx, cy), `size` pixels across its 200-unit box. Ids must be unique per document. */
function waxSeal(cx: number, cy: number, size: number, id: string): string {
  const blot = blotPath();
  const die = blotPath(0.76);
  // The initials tucked into each other, as on the invitation: -9 units of letter-spacing at 60.
  const monogram = (fill: string, dx: number, dy: number) => {
    const set = line([{ font: MARCELLUS, text: `${NAMES.a[0]}${NAMES.b[0]}`, size: 60, fill, tracking: -9 / 60 }], 100 + dx, 0, "middle");
    // Centred on the cap height, which is what dominant-baseline: central does to caps.
    return `<g transform="translate(0 ${n2(100 + dy + set.above / 2)})">${set.svg}</g>`;
  };
  return `<g transform="translate(${n2(cx - size / 2)} ${n2(cy - size / 2)}) scale(${size / 200})">
    <defs>
      <radialGradient id="${id}-dome" cx="33%" cy="26%" r="82%">
        <stop offset="0%" stop-color="${WAX_LIT}"/><stop offset="52%" stop-color="${WAX}"/><stop offset="100%" stop-color="${WAX_SHADOW}"/>
      </radialGradient>
      <radialGradient id="${id}-recess" cx="72%" cy="78%" r="86%">
        <stop offset="0%" stop-color="${WAX_LIT}" stop-opacity="0.9"/><stop offset="45%" stop-color="${WAX}"/><stop offset="100%" stop-color="${WAX_SHADOW}"/>
      </radialGradient>
      <radialGradient id="${id}-sheen" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${id}-shadow" cx="50%" cy="50%" r="50%">
        <stop offset="55%" stop-color="${WAX_SHADOW}" stop-opacity="0.32"/><stop offset="100%" stop-color="${WAX_SHADOW}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="106" cy="110" rx="92" ry="90" fill="url(#${id}-shadow)"/>
    <path d="${blot}" fill="url(#${id}-dome)" stroke="${WAX_SHADOW}" stroke-width="1.25" stroke-opacity="0.55"/>
    <path d="${die}" fill="url(#${id}-recess)"/>
    <path d="${die}" fill="none" stroke="${WAX_SHADOW}" stroke-width="2.5" stroke-opacity="0.42"/>
    <ellipse cx="72" cy="62" rx="46" ry="34" fill="url(#${id}-sheen)" transform="rotate(-28 72 62)"/>
    ${monogram(WAX_SHADOW, 1.6, 1.6)}
    ${monogram(WAX_LIT, 0, 0)}
  </g>`;
}

// ---------------------------------------------------------------------------
// Paper
// ---------------------------------------------------------------------------

/**
 * The invitation's washed sheet, layer for layer as `--wash-layers`:
 * blush in the corners and a green breath off-centre, sampled from the
 * rose artwork so the clusters' own feathered washes melt into it.
 */
function wash(width: number, height: number): string {
  const layers: Array<[number, number, number, number, string, number]> = [
    [0.04, 0.0, 0.58, 0.42, BLUSH, 0.64],
    [0.98, 0.06, 0.52, 0.36, BLUSH_DEEP, 0.6],
    [0.96, 0.98, 0.64, 0.44, BLUSH, 0.62],
    [0.02, 0.94, 0.6, 0.4, BLUSH_SOFT, 0.6],
    [0.76, 0.44, 0.4, 0.3, BLUSH_GREEN, 0.7],
  ];
  const defs = layers
    .map(([cx, cy, rx, ry, colour, fade], i) => {
      // An ellipse in user space: a circle of the x radius, squashed about its own centre.
      const x = cx * width, y = cy * height, r = rx * width, squash = (ry * height) / r;
      return `<radialGradient id="wash-${i}" gradientUnits="userSpaceOnUse" cx="${n2(x)}" cy="${n2(y)}" r="${n2(r)}" gradientTransform="translate(${n2(x)} ${n2(y)}) scale(1 ${squash.toFixed(4)}) translate(${n2(-x)} ${n2(-y)})">
        <stop offset="0" stop-color="${colour}"/><stop offset="${fade}" stop-color="${colour}" stop-opacity="0"/>
      </radialGradient>`;
    })
    .join("");
  return `<defs>${defs}</defs>${layers.map((_, i) => `<rect width="${width}" height="${height}" fill="url(#wash-${i})"/>`).join("")}`;
}

/**
 * A whisper of laid-paper grain. It is what keeps a wash this pale from
 * banding into contour lines on an 8-bit print, and what makes the sheet
 * read as stock rather than as a screen.
 */
function grain(width: number, height: number, opacity = 0.05): string {
  return `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
    <rect width="${width}" height="${height}" filter="url(#grain)" opacity="${opacity}"/>`;
}

const svgDoc = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;

const keyline = (r: Rect, inset: number, color: string, weight: number) =>
  `<rect x="${n2(r.x - inset)}" y="${n2(r.y - inset)}" width="${n2(r.w + 2 * inset)}" height="${n2(r.h + 2 * inset)}" fill="none" stroke="${color}" stroke-width="${weight}"/>`;

// ---------------------------------------------------------------------------
// Roses
// ---------------------------------------------------------------------------

type Cluster = "corner-top-left" | "corner-bottom-left" | "corner-bottom-right";

type Bloom = {
  cluster: Cluster;
  /** Drawn width in pixels; the height follows the artwork. */
  width: number;
  /** Where its top-left corner lands, which may be off the card: the clusters bleed. */
  x: number;
  y: number;
  /** Mirrored left to right. Watercolour has no handedness, so a corner can serve the other side. */
  flop?: boolean;
};

/** The roses alone, on a transparent card the size of the layout. */
async function bloomLayer(width: number, height: number, blooms: Bloom[]): Promise<Buffer> {
  const inputs: OverlayOptions[] = [];
  for (const b of blooms) {
    let art = sharp(path.join(FLORALS, `${b.cluster}.webp`)).resize({ width: Math.round(b.width) });
    if (b.flop) art = art.flop();
    const { data, info } = await art.png().toBuffer({ resolveWithObject: true });
    // sharp will not composite past the canvas, so cut the part that lands on it.
    const left = Math.max(0, -Math.round(b.x));
    const top = Math.max(0, -Math.round(b.y));
    const w = Math.min(info.width - left, width - Math.max(0, Math.round(b.x)));
    const h = Math.min(info.height - top, height - Math.max(0, Math.round(b.y)));
    if (w <= 0 || h <= 0) continue;
    const piece = await sharp(data).extract({ left, top, width: w, height: h }).png().toBuffer();
    inputs.push({ input: piece, left: Math.max(0, Math.round(b.x)), top: Math.max(0, Math.round(b.y)) });
  }
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(inputs)
    .raw()
    .toBuffer();
}

// ---------------------------------------------------------------------------
// Making a layout
// ---------------------------------------------------------------------------

/*
 * Over a photo, a rose keeps only its petals, leaves and gold line. The
 * clusters are deliberately not cut out: each carries its own wash,
 * feathered to melt into the paper, and over a face that wash is a pale
 * box. So the bloom is lifted off its wash here. Ink is anything darker
 * or more coloured than the near-white, near-grey wash; a petal's own
 * highlights fail that test too, but they are enclosed by the petal's
 * outline, so the mask's enclosed holes are filled, while
 * the wash between the blooms reaches the transparent edge of the
 * artwork and stays out.
 */
const WASH_FLOOR = 238;
const WASH_CHROMA = 28;
const INK_THRESHOLD = 60;
const SCORE_BLUR = 2;
const EDGE_BLUR = 0.8;
/** Holes larger than this share of the artwork are wash showing between blooms, not a highlight. */
const HOLE_LIMIT = 0.004;
/** The least share of the artwork a piece of ink must be to lie over a photo rather than behind it. */
const BLOOM_SHARE = 0.03;

async function petalMask(roses: Buffer, width: number, height: number): Promise<Float32Array> {
  const size = width * height;
  const score = Buffer.alloc(size);
  let artwork = 0;
  for (let i = 0, p = 0; i < size; i++, p += 4) {
    if (roses[p + 3]! < 40) continue;
    artwork++;
    const r = roses[p]!, g = roses[p + 1]!, b = roses[p + 2]!;
    const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
    score[i] = Math.min(255, Math.max(0, WASH_FLOOR - lo) * 3 + Math.max(0, hi - lo - WASH_CHROMA) * 4);
  }
  // The wash is speckled where the brush was dry, so the score is
  // smoothed before it is cut, or the edge follows every speck.
  const smooth = await blurPlane(score, width, height, SCORE_BLUR);
  let ink = new Uint8Array(size);
  for (let i = 0; i < size; i++) if (smooth[i]! > INK_THRESHOLD) ink[i] = 1;

  // The wash's side of every gap: reachable from outside the artwork without crossing ink.
  const outside = new Uint8Array(size);
  const stack: number[] = [];
  for (let i = 0; i < size; i++) {
    if (roses[i * 4 + 3]! < 40 && !ink[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  }
  flood(stack, outside, (j) => !ink[j], width, height);

  // What is left is enclosed. Small enclosures are highlights; large ones are wash a bloom ring encircles.
  for (const members of components(size, width, height, (j) => !ink[j] && !outside[j])) {
    if (members.length < artwork * HOLE_LIMIT) for (const j of members) ink[j] = 1;
  }

  // Over a photo only the blooms themselves lie on top. A stray leaf,
  // a seed or a tendril on its own would be a pale ghost on a dark
  // photo, so the small pieces of ink go behind it, as if the print had
  // been laid on the spray and the roses over the print.
  const kept = new Uint8Array(size);
  for (const members of components(size, width, height, (j) => ink[j] === 1)) {
    if (members.length >= artwork * BLOOM_SHARE) for (const j of members) kept[j] = 255;
  }
  ink = kept;

  // An antialiased edge, and never past the artwork's own alpha.
  const soft = await blurPlane(Buffer.from(ink), width, height, EDGE_BLUR);
  const cover = new Float32Array(size);
  for (let i = 0; i < size; i++) cover[i] = (soft[i]! / 255) * (roses[i * 4 + 3]! / 255);
  return cover;
}

async function blurPlane(plane: Buffer, width: number, height: number, sigma: number): Promise<Buffer> {
  // sharp hands a one-channel image back as three unless told otherwise.
  return sharp(plane, { raw: { width, height, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
}

/** The 4-connected runs of pixels that pass `inside`. */
function* components(size: number, width: number, height: number, inside: (j: number) => boolean): Generator<number[]> {
  const seen = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (seen[i] || !inside(i)) continue;
    const members = [i];
    seen[i] = 1;
    for (let q = 0; q < members.length; q++) {
      const j = members[q]!;
      const x = j % width, y = (j - x) / width;
      for (const k of [x > 0 ? j - 1 : -1, x < width - 1 ? j + 1 : -1, y > 0 ? j - width : -1, y < height - 1 ? j + width : -1]) {
        if (k >= 0 && !seen[k] && inside(k)) {
          seen[k] = 1;
          members.push(k);
        }
      }
    }
    yield members;
  }
}

function flood(stack: number[], mark: Uint8Array, open: (j: number) => boolean, width: number, height: number): void {
  while (stack.length) {
    const j = stack.pop()!;
    const x = j % width, y = (j - x) / width;
    for (const k of [x > 0 ? j - 1 : -1, x < width - 1 ? j + 1 : -1, y > 0 ? j - width : -1, y < height - 1 ? j + width : -1]) {
      if (k >= 0 && !mark[k] && open(k)) {
        mark[k] = 1;
        stack.push(k);
      }
    }
  }
}

/**
 * Renders the card, lays the roses on it, and cuts the slots: magenta
 * wherever a slot shows photo, the roses' petals over the photo's
 * corners with their own transparency, so the overlay puts a rose on
 * the photo exactly as the watercolour lies on the card. Then checks the
 * slots come back from the booth's own detector as they were drawn.
 */
async function render(file: string, width: number, height: number, card: string, slots: Rect[], blooms: Bloom[] = []): Promise<void> {
  const base = await sharp(Buffer.from(svgDoc(width, height, card))).ensureAlpha().raw().toBuffer();
  const roses = blooms.length ? await bloomLayer(width, height, blooms) : null;
  const petals = roses ? await petalMask(roses, width, height) : null;
  const out = Buffer.alloc(width * height * 4);

  const inSlot = new Uint8Array(width * height);
  for (const s of slots) {
    for (let y = s.y; y < s.y + s.h; y++) inSlot.fill(1, y * width + s.x, y * width + s.x + s.w);
  }

  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    const ra = roses ? roses[p + 3]! / 255 : 0;
    if (!inSlot[i]) {
      for (let c = 0; c < 3; c++) out[p + c] = roses ? Math.round(roses[p + c]! * ra + base[p + c]! * (1 - ra)) : base[p + c]!;
      out[p + 3] = 255;
      continue;
    }
    const cover = petals ? petals[i]! : 0;
    if (cover < 0.02) {
      out[p] = 255, out[p + 1] = 0, out[p + 2] = 255, out[p + 3] = 255;
    } else {
      out[p] = roses![p]!, out[p + 1] = roses![p + 1]!, out[p + 2] = roses![p + 2]!;
      out[p + 3] = Math.round(cover * 255);
    }
  }

  // Petals can close a pocket of magenta off from the rest of its slot,
  // which the detector would report as a stray mark. A pocket is photo
  // all the same, so it becomes clear rather than magenta.
  for (const s of slots) clearPockets(out, width, s);

  const image: Rgba = { width, height, data: new Uint8Array(out.buffer, out.byteOffset, out.byteLength) };
  const found = detectSlots(image);
  const drawn = slots.map((s) => `${s.x},${s.y} ${s.w}x${s.h}`).join(" | ");
  const detected = found.slots.map((s) => `${s.x},${s.y} ${s.width}x${s.height}`).join(" | ");
  if (detected !== drawn || found.warnings.length) {
    throw new Error(`${file}: drew ${drawn}, the booth finds ${detected}${found.warnings.length ? ` (${found.warnings.join("; ")})` : ""}`);
  }

  await sharp(out, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(TEMPLATES, file));
  console.log("wrote", path.join("templates", file));
}

function clearPockets(data: Buffer, width: number, s: Rect): void {
  const isMagenta = (i: number) => data[i * 4] === 255 && data[i * 4 + 1] === 0 && data[i * 4 + 2] === 255 && data[i * 4 + 3] === 255;
  const reached = new Uint8Array(s.w * s.h);
  const stack: number[] = [];
  // Seed from the slot's middle, which no corner rose reaches.
  const seed = (s.y + Math.floor(s.h / 2)) * width + s.x + Math.floor(s.w / 2);
  if (!isMagenta(seed)) throw new Error("A rose covers the middle of a slot");
  stack.push(seed);
  reached[Math.floor(s.h / 2) * s.w + Math.floor(s.w / 2)] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width, y = (i - x) / width;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      if (nx < s.x || ny < s.y || nx >= s.x + s.w || ny >= s.y + s.h) continue;
      const local = (ny - s.y) * s.w + (nx - s.x);
      const j = ny * width + nx;
      if (reached[local] || !isMagenta(j)) continue;
      reached[local] = 1;
      stack.push(j);
    }
  }
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      const j = (s.y + y) * width + s.x + x;
      // Clear, and not magenta: the detector reads colour, not alpha.
      if (!reached[y * s.w + x] && isMagenta(j)) data.fill(0, j * 4, j * 4 + 4);
    }
  }
}

// ---------------------------------------------------------------------------
// The four layouts
// ---------------------------------------------------------------------------

/** One thing in a vertical stack: how far its ink reaches above and below its baseline, and how to draw it there. */
type Item = { above: number; below: number; draw: (cx: number, baseline: number) => string };

const textItem = (runs: Run[], gap = 0): Item => {
  const probe = line(runs, 0, 0, "middle", gap);
  return { above: probe.above, below: probe.below, draw: (cx, y) => line(runs, cx, y, "middle", gap).svg };
};
const sprigItem = (scale: number, heart?: string): Item => ({
  above: (SPRIG_H / 2) * scale,
  below: (SPRIG_H / 2) * scale,
  draw: (cx, y) => sprig(cx, y, scale, BRASS, heart).svg,
});
const sealItem = (size: number, id: string): Item => ({ above: size / 2, below: size / 2, draw: (cx, y) => waxSeal(cx, y, size, id) });

/**
 * Stacks items down a centre line, `gaps[i]` of clear space between the
 * ink of item i and item i + 1, the whole block's ink centred between
 * top and bottom. Measured ink, not font boxes, so it is centred the way
 * the eye sees it.
 */
function stack(cx: number, top: number, bottom: number, items: Item[], gaps: number[]): string {
  const height = items.reduce((sum, it) => sum + it.above + it.below, 0) + gaps.reduce((a, b) => a + b, 0);
  let y = (top + bottom) / 2 - height / 2;
  return items
    .map((it, i) => {
      const svg = it.draw(cx, y + it.above);
      y += it.above + it.below + (gaps[i] ?? 0);
      return svg;
    })
    .join("");
}

/** A fine brass rule round a group of photos, as a mount: one line, so photos set close never get two. */
function groupKeyline(slots: Rect[], inset: number, weight: number): string {
  const x0 = Math.min(...slots.map((s) => s.x)), y0 = Math.min(...slots.map((s) => s.y));
  const x1 = Math.max(...slots.map((s) => s.x + s.w)), y1 = Math.max(...slots.map((s) => s.y + s.h));
  return keyline({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, inset, BRASS, weight);
}

/**
 * Rose garden: one photo, landscape, the names stacked in a column
 * beside it like a place card. The invitation's corner roses lean in
 * from the top left and the bottom right, the top one lying over the
 * photo's corner. Names, date and venue.
 */
async function roseGarden(): Promise<void> {
  const W = LONG, H = SHORT;
  const photo: Rect = { x: 112, y: 112, w: 1240, h: 930 };
  const keyInset = 18;
  // The column: from the photo's keyline to as far from the right edge as the keyline is from the left.
  const colLeft = photo.x + photo.w + keyInset;
  const colRight = W - (photo.x - keyInset);
  const cx = (colLeft + colRight) / 2;
  const roseTop = H - 420;

  const type = stack(cx, photo.y, roseTop + 60, [
    textItem([caps(NAMES.a, 72)]),
    textItem([ampersand(108)]),
    textItem([caps(NAMES.b, 72)]),
    sprigItem(1.75),
    textItem([caps(DATE, 28, INK, 0.14)]),
    textItem([italic(VENUE, 40)]),
  ], [22, 22, 46, 46, 26]);

  const card = `<rect width="${W}" height="${H}" fill="${PAPER}"/>${wash(W, H)}${grain(W, H)}
    ${keyline(photo, keyInset, BRASS, 2)}
    ${type}`;
  await render("05-rose-garden.png", W, H, card, [photo], [
    { cluster: "corner-top-left", width: 430, x: -64, y: -70 },
    { cluster: "corner-bottom-right", width: 440, x: W - 372, y: roseTop },
  ]);
}

/**
 * Engraved: four photos, landscape, in the invitation's brass line: a
 * double rule round the card, and across its middle the names either
 * side of the sprig, with the duogram's two rings at its heart where
 * the ampersand would be. Names only.
 */
async function engraved(): Promise<void> {
  const W = LONG, H = SHORT;
  const outer = 62, inner = 74, air = 26;
  const top = inner + air;
  const gap = 24;
  const band = 178;
  const h = Math.floor((H - 2 * top - band) / 2);
  const w = Math.floor((W - 2 * top - gap) / 2);
  const slots: Rect[] = [0, 1].flatMap((r) =>
    [0, 1].map((c) => ({ x: top + c * (w + gap), y: top + r * (h + band), w, h })),
  );
  const cy = top + h + band / 2;
  const cx = W / 2;

  const ornament = sprig(cx, cy, 3.6, BRASS, rings(1.35));
  const nameSize = 70;
  // The caps' middle on the line through the rings, which is where the eye puts the sprig's stalk.
  const probe = line([caps(NAMES.b, nameSize)], 0, 0);
  const baseline = cy + probe.above / 2;
  const reach = ornament.width / 2 + 32;

  const card = `<rect width="${W}" height="${H}" fill="${PAPER}"/>${grain(W, H, 0.035)}
    <rect x="${outer}" y="${outer}" width="${W - 2 * outer}" height="${H - 2 * outer}" fill="none" stroke="${INK}" stroke-width="2.5"/>
    <rect x="${inner}" y="${inner}" width="${W - 2 * inner}" height="${H - 2 * inner}" fill="none" stroke="${BRASS}" stroke-width="1.25"/>
    ${ornament.svg}
    ${line([caps(NAMES.a, nameSize)], cx - reach, baseline, "end").svg}
    ${line([caps(NAMES.b, nameSize)], cx + reach, baseline, "start").svg}`;
  await render("06-engraved.png", W, H, card, slots);
}

/**
 * Bouquet: three photos, portrait, the first large and the other two
 * beneath it, on the washed sheet. A rose cluster lies over the large
 * photo's top right corner and another grows in from the bottom left
 * under the names. Names and date.
 */
async function bouquet(): Promise<void> {
  const W = SHORT, H = LONG;
  const m = 96, gap = 18;
  const heroW = W - 2 * m;
  const hero: Rect = { x: m, y: m, w: heroW, h: Math.round((heroW * 3) / 4) };
  const smallW = Math.floor((heroW - gap) / 2);
  const smallH = Math.round((smallW * 3) / 4);
  const y2 = hero.y + hero.h + gap;
  const slots: Rect[] = [hero, { x: m, y: y2, w: smallW, h: smallH }, { x: W - m - smallW, y: y2, w: smallW, h: smallH }];
  const keyInset = 16;

  const type = stack(W / 2, y2 + smallH + keyInset, H - m, [
    textItem([caps(NAMES.a, 88), ampersand(124), caps(NAMES.b, 88)], 30),
    sprigItem(2),
    textItem([caps(DATE, 32, INK, 0.14)]),
  ], [44, 40]);

  const card = `<rect width="${W}" height="${H}" fill="${PAPER}"/>${wash(W, H)}${grain(W, H)}
    ${groupKeyline(slots, keyInset, 1.75)}
    ${type}`;
  await render("07-bouquet.png", W, H, card, slots, [
    { cluster: "corner-top-left", width: 400, x: W - 336, y: -66, flop: true },
    { cluster: "corner-bottom-left", width: 600, x: -150, y: H - 330 },
  ]);
}

/**
 * Two strips: portrait, two identical strips of three side by side, to
 * be cut apart lengthwise, one for the guestbook and one to keep. Each
 * foot carries the couple's wax seal over the names and the date.
 * Reading order pairs the strips row by row, so the sidecar maps slots
 * [A1, B1, A2, B2, A3, B3] to shots [1,1,2,2,3,3].
 */
async function twoStrips(): Promise<void> {
  const W = SHORT, H = LONG;
  const half = W / 2;
  // Narrow enough that the keylines clear the borderless crop at the card's sides.
  const w = 452, h = Math.round((w * 3) / 4), gap = 18, top = 76;
  const slots: Rect[] = [0, 1, 2].flatMap((r) =>
    [0, 1].map((s) => ({ x: Math.round(s * half + (half - w) / 2), y: top + r * (h + gap), w, h })),
  );
  const keyInset = 12;
  const footTop = top + 3 * h + 2 * gap + keyInset;
  const footBottom = H - top;

  const strips = [0, 1].map((s) => {
    const own = slots.filter((_, i) => i % 2 === s);
    return (
      groupKeyline(own, keyInset, 1.5) +
      stack(s * half + half / 2, footTop, footBottom, [
        sealItem(210, `seal-${s}`),
        textItem([caps(NAMES.a, 42), ampersand(60), caps(NAMES.b, 42)], 14),
        sprigItem(1.5),
        textItem([caps(DATE, 25, INK, 0.14)]),
      ], [48, 34, 32])
    );
  });
  // Where to cut: short ticks at the head and foot, clear of the
  // borderless crop, rather than a line down the middle that shows
  // wherever the scissors wander from it.
  const ticks = [
    `<line x1="${half}" y1="${top - 44}" x2="${half}" y2="${top - 16}"/>`,
    `<line x1="${half}" y1="${H - top + 16}" x2="${half}" y2="${H - top + 44}"/>`,
  ].join("");

  const card = `<rect width="${W}" height="${H}" fill="${PAPER}"/>${grain(W, H, 0.035)}
    <g stroke="${BRASS}" stroke-width="2">${ticks}</g>
    ${strips.join("")}`;
  await render("08-two-strips.png", W, H, card, slots);
  await writeFile(path.join(TEMPLATES, "08-two-strips.json"), JSON.stringify({ shots: [1, 1, 2, 2, 3, 3] }, null, 2) + "\n");
}

// ---------------------------------------------------------------------------

await access(FLORALS).catch(() => {
  throw new Error(`The roses come from the wedding planner's florals, not found at ${FLORALS}. Set WEDDING_PLANNER_DIR.`);
});
await mkdir(TEMPLATES, { recursive: true });
await roseGarden();
await engraved();
await bouquet();
await twoStrips();
