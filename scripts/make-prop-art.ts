/** Writes the props drawn as SVG files into core (`prop-art.ts`). Then run `pnpm ipad:assets`, and commit both. */
import { writeFile } from "node:fs/promises";
import { PROP_ART_MODULE, propArtModule } from "./prop-art";

const module = await propArtModule();
await writeFile(PROP_ART_MODULE, module);
console.log(`wrote ${module.match(/^export const /gm)?.length ?? 0} props, ${Math.round(module.length / 1024)} KB`);
