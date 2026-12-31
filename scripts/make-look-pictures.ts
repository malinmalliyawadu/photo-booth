/**
 * Writes the pictures the filters are finished with (the light leak, the
 * vignette and the grain) out of `finishPicture` into `packages/core/looks`,
 * where the compositor reads them, the browser's copies come from and the
 * iPad app's project bundles them. Commit what it writes; `pnpm test` fails
 * while they are stale.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { FINISH_PICTURES, finishPicture } from "../packages/core/src/index";

const OUT = path.resolve(import.meta.dirname, "../packages/core/looks");

await mkdir(OUT, { recursive: true });
for (const name of FINISH_PICTURES) {
  const { data, size } = finishPicture(name);
  await sharp(data, { raw: { width: size, height: size, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(OUT, `${name}.png`));
}
console.log(`wrote ${FINISH_PICTURES.join(", ")} to packages/core/looks`);
