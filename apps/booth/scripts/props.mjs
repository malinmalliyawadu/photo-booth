/**
 * Copies the pictures of the 3D props and of the looks' finishes into
 * public/, where the browser loads them; they live in packages/core, where the compositor reads the
 * same ones. Run before every dev and build.
 */
import { cp, rm } from "node:fs/promises";
import path from "node:path";

for (const pictures of ["props", "looks"]) {
  const out = path.resolve(import.meta.dirname, "../public", pictures);
  await rm(out, { recursive: true, force: true });
  await cp(path.resolve(import.meta.dirname, "../../../packages/core", pictures), out, { recursive: true });
}
