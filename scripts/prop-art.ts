/**
 * The props drawn as SVG files (`packages/core/art`) as the module core
 * reads them from (`prop-art-files.ts`). Core has no filesystem, and the
 * kiosk's bundle takes the artwork as a string, so the files are written
 * into code: checked for what the two renderers draw alike, cropped to
 * the drawing (a prop is placed by fractions of its artwork, so a margin
 * would move it), and with their ids and spaces shortened.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const ART = path.join(ROOT, "packages/core/art");
export const PROP_ART_MODULE = path.join(ROOT, "packages/core/src/prop-art-files.ts");

/** What librsvg and Safari draw alike. */
const ALLOWED = new Set(["svg", "defs", "g", "path", "circle", "ellipse", "rect", "linearGradient", "radialGradient", "stop", "use"]);
/** Pixels per unit when looking for the drawing's edges. */
const LOOK = 2;

export async function propArtModule(): Promise<string> {
  const files = (await readdir(ART)).filter((f) => f.endsWith(".svg")).sort();
  const props = await Promise.all(
    files.map(async (file) => {
      const { svg, width, height } = await propArt(await readFile(path.join(ART, file), "utf8"), file);
      const name = path.basename(file, ".svg").toUpperCase().replaceAll("-", "_");
      return `export const ${name}: Art = {\n  width: ${width},\n  height: ${height},\n  svg: ${JSON.stringify(svg)},\n};\n`;
    }),
  );
  return `// Written by \`pnpm props\` from packages/core/art. Change the SVG there, not this.\nimport type { Art } from "./prop-art";\n\n${props.join("\n")}`;
}

export async function propArt(source: string, file: string): Promise<{ svg: string; width: number; height: number }> {
  const svg = source.replace(/<\?xml[^]*?\?>|<!--[^]*?-->/g, "").trim();
  const refused = [...svg.matchAll(/<([a-zA-Z][\w:]*)/g)].map((m) => m[1]!).filter((tag) => !ALLOWED.has(tag));
  if (refused.length) throw new Error(`${file} uses ${[...new Set(refused)].join(", ")}, which the kiosk and the print may draw differently`);
  if (/\s(filter|mask|clip-path|class|style)=/.test(svg)) throw new Error(`${file} uses a filter, mask, clip path or stylesheet; only plain attributes draw alike`);

  const box = /<svg[^>]*\sviewBox="([^"]+)"/.exec(svg)?.[1]?.trim().split(/[\s,]+/).map(Number);
  if (box?.length !== 4 || box.some((n) => !Number.isFinite(n))) throw new Error(`${file} has no viewBox`);
  const [x, y, w, h] = box as [number, number, number, number];
  const root = (vx: number, vy: number, vw: number, vh: number, scale = 1) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw * scale}" height="${vh * scale}" fill="${/<svg[^>]*\sfill="([^"]+)"/.exec(svg)?.[1] ?? "black"}">`;
  const body = svg.slice(svg.indexOf(">") + 1);

  const { data, info } = await sharp(Buffer.from(root(x, y, w, h, LOOK) + body)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let [left, top, right, bottom] = [info.width, info.height, -1, -1];
  for (let py = 0; py < info.height; py++) {
    for (let px = 0; px < info.width; px++) {
      if (data[(py * info.width + px) * 4 + 3]! < 8) continue;
      left = Math.min(left, px);
      right = Math.max(right, px);
      top = Math.min(top, py);
      bottom = Math.max(bottom, py);
    }
  }
  if (right < 0) throw new Error(`${file} draws nothing`);
  const x0 = x + Math.floor(left / LOOK);
  const y0 = y + Math.floor(top / LOOK);
  const width = x + Math.ceil((right + 1) / LOOK) - x0;
  const height = y + Math.ceil((bottom + 1) / LOOK) - y0;

  const ids = new Map([...body.matchAll(/\sid="([^"]+)"/g)].map((m, i) => [m[1]!, `p${i.toString(36)}`]));
  const small = body
    .replace(/(\sid="|url\(#|href="#)([^")]+)/g, (_, before: string, id: string) => before + (ids.get(id) ?? id))
    .replace(/>\s+</g, "><")
    .replace(/\s+/g, " ");
  return { svg: root(x0, y0, width, height) + small, width, height };
}
