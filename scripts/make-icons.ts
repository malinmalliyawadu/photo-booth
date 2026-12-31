/**
 * Rasterises the booth's icon (apps/booth/src/app/icon.svg) into the
 * Apple touch icon Next links from the app directory, for an attendant
 * who keeps /admin on their phone's home screen. Run it after changing
 * the SVG and commit the PNG.
 */
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const APP = path.join(ROOT, "apps/booth/src/app");
const SOURCE = path.join(APP, "icon.svg");

async function png(size: number, file: string) {
  await sharp(SOURCE, { density: (72 * size) / 512 })
    .resize(size, size)
    .flatten({ background: "#0d0a0f" })
    .png({ compressionLevel: 9 })
    .toFile(file);
  console.log("wrote", path.relative(ROOT, file));
}

await png(180, path.join(APP, "apple-icon.png"));
