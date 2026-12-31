/**
 * Writes what the iPad app (apps/ipad) takes from the web booth: the
 * catalogue and the parity cases (`ipad-catalogue.ts`), the props' and
 * pose ideas' artwork as PNGs, and the app icon. The PNGs come from sharp,
 * which is what draws the props on the print. Run it after changing any of
 * them in `packages/core` and commit what it writes.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { POSES, POSE_ART, PROPS } from "../packages/core/src/index";
import { catalogue, parity, toJson } from "./ipad-catalogue";

const ROOT = path.resolve(import.meta.dirname, "..");
const APP = path.join(ROOT, "apps/ipad");
const RESOURCES = path.join(APP, "App/Resources");
const KIT = path.join(APP, "BoothKit");
/** A crown on the nearest face, on the sharpest iPad. */
const PROP_WIDTH = 720;
/** The countdown's picture, 96 points at 3x. */
const POSE_WIDTH = 288;

async function png(svg: string, from: number, to: number, file: string) {
  await sharp(Buffer.from(svg), { density: (72 * to) / from }).resize({ width: to }).png({ compressionLevel: 9 }).toFile(file);
}

await rm(path.join(RESOURCES, "Props"), { recursive: true, force: true });
for (const dir of ["Props", "Poses"]) await mkdir(path.join(RESOURCES, dir), { recursive: true });
await writeFile(path.join(KIT, "Sources/BoothKit/Resources/catalogue.json"), toJson(catalogue()));
await writeFile(path.join(KIT, "Tests/BoothKitTests/Fixtures/parity.json"), toJson(parity()));
// The models' pictures the app takes straight from core (project.yml).
for (const { id, art, model } of PROPS) if (art && !model) await png(art.svg, art.width, PROP_WIDTH, path.join(RESOURCES, `Props/prop-${id}.png`));
for (const { id } of POSES) await png(POSE_ART[id].svg, POSE_ART[id].width, POSE_WIDTH, path.join(RESOURCES, `Poses/pose-${id}.png`));
await sharp(path.join(ROOT, "apps/booth/src/app/icon.svg"), { density: 144 })
  .resize(1024, 1024)
  .flatten({ background: "#0d0a0f" })
  .png({ compressionLevel: 9 })
  .toFile(path.join(RESOURCES, "Assets.xcassets/AppIcon.appiconset/icon.png"));
console.log(`wrote the catalogue, ${PROPS.filter((p) => p.art && !p.model).length} drawn props, ${POSES.length} poses and the icon to ${path.relative(ROOT, APP)}`);
