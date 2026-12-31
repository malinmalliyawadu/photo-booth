/**
 * Photographs the 3D props (`models.ts`) from every side a guest's head
 * can turn to the camera, into `packages/core/props`, where the kiosks and
 * the compositor take the one nearest the guest's own turn. Rendering at
 * the event would take a 3D engine in three places that agree; a picture
 * takes none, and the print is what the guest saw.
 *
 * `pnpm props:3d`, or `pnpm props:3d crown halo` for some. It needs
 * Playwright's Chromium. Commit what it writes.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { chromium, type Browser } from "@playwright/test";
import sharp from "sharp";
import { CHIP, PROPS, VIEW_NAMES, propViewFile, type Prop, type PropId } from "../../packages/core/src/index";
import type * as Page from "./page";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(ROOT, "packages/core/props");
const THREE = path.join(ROOT, "node_modules/three");
/** A hat on a guest who fills the photo, on the print. Drawn at twice that and brought down, for smooth edges. */
const SIZE = 420;
/** The mouth in the models' own space, where the eyes are the origin. */
const MOUTH = -0.5;
const HOST = "http://props.localhost";
/** Models photographed at once. */
const TABLES = 4;

const wanted = process.argv.slice(2);
const props = PROPS.filter((p) => p.model && (wanted.length === 0 || wanted.includes(p.id)));
if (props.length === 0) throw new Error(`no such model: ${wanted.join(", ")}`);

const browser = await chromium.launch({
  channel: "chromium",
  args: ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "darwin" ? ["--use-angle=metal"] : [])],
});
try {
  const queue = [...props];
  const sizes = await Promise.all(Array.from({ length: TABLES }, () => photograph(browser, queue)));
  console.log(`${(sizes.reduce((a, b) => a + b) / 1e6).toFixed(1)} MB in ${path.relative(ROOT, OUT)}`);
} finally {
  await browser.close();
}

/** Takes models off the queue until it is empty; how many bytes it wrote. */
async function photograph(browser: Browser, queue: Prop[]): Promise<number> {
  const page = await browser.newPage();
  page.on("pageerror", (err) => console.error(err));
  page.on("console", (m) => m.type() === "error" && console.error(m.text()));
  await page.route(`${HOST}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/") {
      const imports = { three: "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" };
      return route.fulfill({ contentType: "text/html", body: `<script type="importmap">${JSON.stringify({ imports })}</script>` });
    }
    const file = pathname.startsWith("/three/") ? path.join(THREE, pathname.slice("/three/".length)) : path.join(import.meta.dirname, pathname);
    const code = await readFile(file, "utf8").catch(() => null);
    if (code === null) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: "text/javascript", body: file.endsWith(".ts") ? stripTypeScriptTypes(code) : code });
  });
  await page.goto(`${HOST}/`);
  const table = await page.evaluateHandle((url) => import(url) as Promise<typeof Page>, `${HOST}/page.ts`);

  let bytes = 0;
  for (let prop = queue.shift(); prop; prop = queue.shift()) {
    const { id } = prop;
    const { width, pin, offset, depth, to } = prop.model!;
    const framing = { at: { x: offset.x, y: (to === "mouth" ? MOUTH : 0) - offset.y, z: -depth }, width, pin };
    await rm(path.join(OUT, id), { recursive: true, force: true });
    await mkdir(path.join(OUT, id), { recursive: true });
    await table.evaluate((t, [id, size]) => t.wear(id, size), [id as Exclude<PropId, "none">, SIZE * 2] as const);
    const save = async (view: string, shot: sharp.Sharp) => {
      const picture = await shot.webp({ quality: 76, alphaQuality: 80, effort: 6 }).toBuffer();
      await writeFile(path.join(OUT, propViewFile(id, view)), picture);
      bytes += picture.length;
    };
    const shoot = async (yaw: number, pitch: number, shadow: boolean) => {
      const url = await table.evaluate((t, [pose, framing, shadow]) => t.shoot(pose, framing, shadow), [{ yaw, pitch }, framing, shadow] as const);
      return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    };
    for (const view of VIEW_NAMES) {
      const [yaw, pitch] = view.split("_").map(Number) as [number, number];
      const shot = await sharp(await shoot(yaw, pitch, true)).resize(SIZE, SIZE).png().toBuffer();
      await refuseCutOff(shot, `${id} ${view}`);
      await save(view, sharp(shot));
    }
    const front = await sharp(await shoot(0, 0, false)).trim({ threshold: 4 }).png().toBuffer();
    await save(CHIP, sharp(front).resize(SIZE, SIZE, { fit: "inside", withoutEnlargement: true }));
    console.log(`${id}: ${VIEW_NAMES.length} views`);
  }
  await page.close();
  return bytes;
}

/** A hat that runs off its own picture would be cut off in the photo too. */
async function refuseCutOff(shot: Buffer, what: string) {
  const { data, info } = await sharp(shot).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < info.width; i++) {
    const edge = [data[i]!, data[(info.height - 1) * info.width + i]!, data[i * info.width]!, data[i * info.width + info.width - 1]!];
    if (edge.some((alpha) => alpha > 8)) throw new Error(`${what} is cut off at the edge of its picture: widen its model's fit in props.ts, or move its pin`);
  }
}
