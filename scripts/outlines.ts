/**
 * Type for the generated artwork, set as glyph outlines from the font
 * files in scripts/fonts, so a PNG comes out the same on any machine
 * and no font has to be installed for librsvg to find. Marcellus and
 * EB Garamond italic are the wedding invitation's two founts (OFL).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import * as fontkit from "fontkit";

const FONTS = path.join(import.meta.dirname, "fonts");

export const n2 = (n: number) => n.toFixed(2);

/** Parsed with `create`, which fontkit declares for every platform (its `openSync` is typed for Node resolution only). */
function openFont(file: string): fontkit.Font {
  const font = fontkit.create(readFileSync(path.join(FONTS, file)));
  if (!("layout" in font)) throw new Error(`${file} is a collection, not one font`);
  return font;
}

export const MARCELLUS = openFont("Marcellus-Regular.ttf");
export const GARAMOND_ITALIC = openFont("EBGaramond-Italic-latin.woff2");

export type Run = {
  font: fontkit.Font;
  text: string;
  size: number;
  fill: string;
  /** Letter-spacing in ems, between glyphs only (never after the last). */
  tracking?: number;
};

type SetRun = {
  svg: string;
  /** Where the ink starts and ends along the line, from the run's origin. */
  inkLeft: number;
  inkRight: number;
  /** How far the ink reaches above and below the baseline. */
  above: number;
  below: number;
};

/** Lays one run out with the font's own kerning, as paths from x = 0 on the baseline. */
function setRun(run: Run): SetRun {
  const scale = run.size / run.font.unitsPerEm;
  const tracking = (run.tracking ?? 0) * run.size;
  const laid = run.font.layout(run.text);
  let x = 0;
  let inkLeft = Infinity, inkRight = -Infinity, above = 0, below = 0;
  const paths: string[] = [];
  laid.glyphs.forEach((glyph, i) => {
    const pos = laid.positions[i]!;
    const d = glyph.path.toSVG();
    if (d) {
      const gx = x + pos.xOffset * scale;
      const gy = -pos.yOffset * scale;
      paths.push(`<path transform="translate(${n2(gx)} ${n2(gy)}) scale(${scale} ${-scale})" d="${d}"/>`);
      inkLeft = Math.min(inkLeft, gx + glyph.bbox.minX * scale);
      inkRight = Math.max(inkRight, gx + glyph.bbox.maxX * scale);
      above = Math.max(above, glyph.bbox.maxY * scale - gy);
      below = Math.max(below, -glyph.bbox.minY * scale + gy);
    }
    x += pos.xAdvance * scale;
    if (i < laid.glyphs.length - 1) x += tracking;
  });
  if (!paths.length) throw new Error(`"${run.text}" drew nothing`);
  return { svg: `<g fill="${run.fill}">${paths.join("")}</g>`, inkLeft, inkRight, above, below };
}

export type Line = { svg: string; width: number; left: number; above: number; below: number };

/**
 * Sets runs side by side on one baseline with `gap` pixels of clear
 * space between one run's ink and the next, anchored on the ink like
 * SVG's text-anchor. Measured ink, not advance widths: an italic
 * ampersand's side bearings are lopsided, and spaced by advance it
 * leans on one name and stands off the other.
 */
export function line(runs: Run[], x: number, baseline: number, anchor: "start" | "middle" | "end" = "middle", gap = 0): Line {
  const set = runs.map(setRun);
  const width = set.reduce((sum, r) => sum + (r.inkRight - r.inkLeft), 0) + gap * (set.length - 1);
  const left = anchor === "start" ? x : anchor === "middle" ? x - width / 2 : x - width;
  let cursor = left;
  const parts = set.map((r) => {
    const part = `<g transform="translate(${n2(cursor - r.inkLeft)} ${n2(baseline)})">${r.svg}</g>`;
    cursor += r.inkRight - r.inkLeft + gap;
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

/** The height of a font's capitals at a size: the measure caps-and-ampersand spacing is taken from. */
export function capHeight(font: fontkit.Font, size: number): number {
  return (font.capHeight * size) / font.unitsPerEm;
}
