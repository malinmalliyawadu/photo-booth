import path from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import { FINISH_PICTURES, finishPicture } from "../packages/core/src/index";

it.each(FINISH_PICTURES)("the %s every screen and the print draw is core's own (run `pnpm looks` and commit)", async (name) => {
  const file = path.resolve(import.meta.dirname, `../packages/core/looks/${name}.png`);
  const { data } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(Buffer.compare(data, Buffer.from(finishPicture(name).data))).toBe(0);
});
