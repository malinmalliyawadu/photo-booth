/**
 * The eight sample photos: what the fake camera returns and what the
 * layout picker and the admin previews put in a layout's slots. Each is
 * an evening out of focus, the lights of a party gone to discs (a
 * garland, candles, a dance floor, a window at noon), so a layout is
 * seen holding something like a photo, in the light of the room it
 * will be used in, without a stranger's face in every preview. Eight
 * scenes, each its own colour and exposure, so the shots a layout
 * repeats can be told apart and the looks in Setup have something to
 * work on.
 *
 * Drawn in linear light and added up, as light is, with a soft rolloff
 * instead of clipping; seeded, so a rerun writes the same files.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const SAMPLES = path.join(ROOT, "packages/worker/samples");
// The kiosk's layout picker and the admin preview show the same photos.
const PUBLIC_SAMPLES = path.join(ROOT, "apps/booth/public/samples");

/** Drawn at half size and enlarged: nothing in them is sharp, and the grain goes on after. */
const W = 900;
const H = 600;
const OUT_W = 1800;
const OUT_H = 1200;

type Rgb = [number, number, number];

function hex(color: string): Rgb {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
}

function toSrgb(linear: number): number {
  const c = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
}

/** mulberry32: small, seeded, the same on every machine. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rnd: () => number, [lo, hi]: [number, number]) => lo + rnd() * (hi - lo);

type Lights = {
  count: number;
  /** Disc radius in pixels of the half-size frame: small is far off, large is near the lens. */
  radius: [number, number];
  /** How bright a disc is, in linear light before the rolloff. */
  intensity: [number, number];
  colors: string[];
  /** The disc's edge, as a share of its radius: a lens's disc is crisp, a lamp across the room is a haze. */
  softness?: number;
  /** Where a light falls, as fractions of the frame. */
  place: (rnd: () => number) => [number, number];
};

type Scene = {
  /** The room behind the lights, top to bottom. */
  sky: [string, string];
  /** A glow in the room: a lamp, a window. */
  glow?: { x: number; y: number; radius: number; color: string; strength: number };
  lights: Lights[];
  exposure: number;
};

/** Along a drooping string of lights between two points, sagging by `sag` of the frame. */
function garland(x1: number, y1: number, x2: number, y2: number, sag: number) {
  return (rnd: () => number): [number, number] => {
    const t = rnd();
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t + sag * 4 * t * (1 - t);
    return [x + (rnd() - 0.5) * 0.01, y + (rnd() - 0.5) * 0.02];
  };
}

const anywhere = (rnd: () => number): [number, number] => [rnd() * 1.1 - 0.05, rnd() * 1.1 - 0.05];
const band = (top: number, bottom: number) => (rnd: () => number): [number, number] => [rnd() * 1.1 - 0.05, top + rnd() * (bottom - top)];

/** The room itself out of focus: walls, tables, people, as broad soft patches of their own light. */
const haze = (colors: string[], strength = 0.05, place = anywhere): Lights => ({ count: 14, radius: [90, 220], intensity: [strength * 0.4, strength], colors, softness: 0.7, place });

const WARM = ["#ffcf8a", "#ffb766", "#ffd9a8", "#ffc27a"];
const CHAMPAGNE = ["#f3dcae", "#e9c98f", "#fff0cf", "#d9b77c"];

const SCENES: Scene[] = [
  // 1. Fairy lights strung across a marquee at night.
  {
    sky: ["#1a1220", "#2c1c22"],
    glow: { x: 0.5, y: 1.1, radius: 0.8, color: "#5a3424", strength: 0.5 },
    lights: [
      haze(["#6b4030", "#3a2430"], 0.06),
      { count: 60, radius: [6, 11], intensity: [0.6, 1.3], colors: WARM, place: garland(-0.05, 0.42, 1.05, 0.36, 0.16) },
      { count: 70, radius: [10, 17], intensity: [0.8, 1.5], colors: WARM, place: garland(-0.05, 0.12, 1.05, 0.2, 0.24) },
      { count: 7, radius: [50, 90], intensity: [0.05, 0.13], colors: WARM, place: anywhere },
    ],
    exposure: 1,
  },
  // 2. Candles down a long table.
  {
    sky: ["#0f0b0c", "#2a170e"],
    glow: { x: 0.45, y: 0.95, radius: 0.7, color: "#7a4018", strength: 0.7 },
    lights: [
      haze(["#5a2e14", "#2a1a14"], 0.08, band(0.3, 1.0)),
      { count: 50, radius: [6, 14], intensity: [0.5, 1.1], colors: ["#ffb35c", "#ffd08f"], place: band(0.42, 0.62) },
      { count: 18, radius: [34, 70], intensity: [0.18, 0.5], colors: ["#ffb35c", "#ff9d45", "#ffc57a"], place: band(0.65, 1.05) },
    ],
    exposure: 1,
  },
  // 3. Champagne and gold, the bar under a chandelier.
  {
    sky: ["#3a2c1c", "#1e1610"],
    glow: { x: 0.55, y: 0.25, radius: 0.6, color: "#8a6a3a", strength: 0.6 },
    lights: [
      haze(["#6a5232", "#2e2216"], 0.07),
      { count: 50, radius: [5, 11], intensity: [0.7, 1.4], colors: CHAMPAGNE, place: band(0.05, 0.45) },
      { count: 30, radius: [20, 46], intensity: [0.12, 0.4], colors: CHAMPAGNE, place: anywhere },
    ],
    exposure: 1.05,
  },
  // 4. Dusk in the garden, the sky gone rose.
  {
    sky: ["#7d5468", "#e3a99a"],
    glow: { x: 0.3, y: 0.85, radius: 0.6, color: "#ffd2b0", strength: 0.5 },
    lights: [
      haze(["#5a3848", "#b07a78"], 0.06, band(0.5, 1.1)),
      { count: 22, radius: [26, 54], intensity: [0.08, 0.22], colors: ["#ffd6cf", "#ffc2c8", "#fbe3d4"], place: anywhere },
      { count: 44, radius: [6, 12], intensity: [0.5, 1.0], colors: WARM, place: garland(-0.05, 0.3, 1.05, 0.26, 0.14) },
    ],
    exposure: 0.95,
  },
  // 5. Late sun through the trees.
  {
    sky: ["#a9b48a", "#55654a"],
    glow: { x: 0.78, y: 0.15, radius: 0.55, color: "#fff1c4", strength: 1.1 },
    lights: [
      haze(["#2e3b26", "#7a8a5a"], 0.1),
      { count: 80, radius: [8, 30], intensity: [0.15, 0.55], colors: ["#fff4cc", "#f2f0b8", "#e8f2c4", "#fffbe6"], place: band(-0.05, 0.55) },
      { count: 8, radius: [60, 100], intensity: [0.04, 0.1], colors: ["#fff4cc"], place: anywhere },
    ],
    exposure: 1,
  },
  // 6. The dance floor, warm lamps and a coloured wash.
  {
    sky: ["#140f22", "#24112a"],
    glow: { x: 0.2, y: 0.4, radius: 0.5, color: "#3b1f5e", strength: 0.6 },
    lights: [
      haze(["#3a1f4e", "#4a2030"], 0.08),
      { count: 46, radius: [5, 11], intensity: [0.7, 1.4], colors: WARM, place: band(0.02, 0.4) },
      { count: 22, radius: [24, 56], intensity: [0.1, 0.32], colors: ["#ffa8c8", "#c4adff", "#ffcf8a", "#ffcf8a"], place: anywhere },
    ],
    exposure: 1,
  },
  // 7. Blue hour over the water, the lodge's lights coming on.
  {
    sky: ["#1c2d4a", "#46506b"],
    glow: { x: 0.5, y: 0.75, radius: 0.9, color: "#6c6a7c", strength: 0.4 },
    lights: [
      haze(["#2a3a58", "#55506a"], 0.06),
      { count: 90, radius: [4, 9], intensity: [0.8, 1.6], colors: WARM, place: band(0.56, 0.7) },
      { count: 12, radius: [26, 50], intensity: [0.06, 0.16], colors: ["#ffcf8a", "#cfe0ff"], place: band(0.3, 1.0) },
    ],
    exposure: 1,
  },
  // 8. A bright room by day, a window behind.
  {
    sky: ["#efe6d8", "#c9b9a2"],
    glow: { x: 0.62, y: 0.3, radius: 0.55, color: "#fffaf0", strength: 1.0 },
    lights: [
      haze(["#a89580", "#fff4e4"], 0.12),
      { count: 18, radius: [40, 90], intensity: [0.05, 0.14], colors: ["#fff8ea", "#ffffff", "#fdeed8"], place: anywhere },
    ],
    exposure: 1,
  },
];

function render(scene: Scene, seed: number): Buffer {
  const rnd = random(seed);
  const light = new Float32Array(W * H * 3);
  const [top, bottom] = [hex(scene.sky[0]), hex(scene.sky[1])];

  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) light[p + c] = top[c]! + (bottom[c]! - top[c]!) * t;
      if (scene.glow) {
        const g = scene.glow;
        const d = Math.hypot(x / W - g.x, (y / H - g.y) * (H / W)) / g.radius;
        const fall = Math.exp(-d * d * 3) * g.strength;
        const color = hex(g.color);
        for (let c = 0; c < 3; c++) light[p + c] = light[p + c]! + color[c]! * fall;
      }
    }
  }

  // Far lights first, so the near ones lie over them; a disc is light added, never paint.
  for (const layer of scene.lights) {
    for (let i = 0; i < layer.count; i++) {
      const [fx, fy] = layer.place(rnd);
      const cx = fx * W;
      const cy = fy * H;
      const r = between(rnd, layer.radius);
      const strength = between(rnd, layer.intensity);
      const color = hex(layer.colors[Math.floor(rnd() * layer.colors.length)]!);
      // A lens's out-of-focus disc: flat, a touch brighter at its rim, with a soft edge.
      const soft = Math.max(1.2, r * (layer.softness ?? 0.08));
      const x0 = Math.max(0, Math.floor(cx - r - soft)), x1 = Math.min(W - 1, Math.ceil(cx + r + soft));
      const y0 = Math.max(0, Math.floor(cy - r - soft)), y1 = Math.min(H - 1, Math.ceil(cy + r + soft));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d > r + soft) continue;
          const edge = Math.min(1, Math.max(0, (r + soft - d) / (2 * soft)));
          const cover = edge * edge * (3 - 2 * edge);
          const rim = 0.8 + 0.35 * (d / r) ** 6;
          const amount = strength * cover * Math.min(rim, 1.15);
          const p = (y * W + x) * 3;
          for (let c = 0; c < 3; c++) light[p + c] = light[p + c]! + color[c]! * amount;
        }
      }
    }
  }

  // A filmic shoulder rather than a clip, then a gentle vignette.
  const out = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const vx = x / W - 0.5, vy = y / H - 0.5;
      const vignette = 1 - 0.35 * (vx * vx + vy * vy) * 2;
      const p = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = light[p + c]! * scene.exposure * vignette;
        out[p + c] = toSrgb(v / (1 + v * 0.55) * 1.25);
      }
    }
  }
  return out;
}

/** Grain at full size, so the enlargement still reads as a photograph rather than a gradient. */
function grain(data: Buffer, seed: number, amount = 5): Buffer {
  const rnd = random(seed ^ 0x9e3779b9);
  for (let i = 0; i < data.length; i += 3) {
    const n = (rnd() + rnd() - 1) * amount;
    for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, Math.round(data[i + c]! + n)));
  }
  return data;
}

export async function samplePhotos(): Promise<void> {
  await mkdir(SAMPLES, { recursive: true });
  await mkdir(PUBLIC_SAMPLES, { recursive: true });
  for (const [i, scene] of SCENES.entries()) {
    const seed = 1009 * (i + 1);
    const small = render(scene, seed);
    const big = await sharp(small, { raw: { width: W, height: H, channels: 3 } }).resize(OUT_W, OUT_H, { kernel: "cubic" }).blur(1.2).raw().toBuffer();
    const photo = sharp(grain(big, seed), { raw: { width: OUT_W, height: OUT_H, channels: 3 } });
    const file = path.join(SAMPLES, `sample-${i + 1}.jpg`);
    await photo.clone().jpeg({ quality: 88, mozjpeg: true }).toFile(file);
    await photo.clone().resize({ width: 600 }).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(PUBLIC_SAMPLES, `sample-${i + 1}.jpg`));
    console.log("wrote", path.relative(ROOT, file));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await samplePhotos();
