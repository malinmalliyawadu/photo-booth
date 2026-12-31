import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";
import { catalogue, parity, toJson } from "./ipad-catalogue";

const KIT = path.resolve(import.meta.dirname, "../apps/ipad/BoothKit");

// The iPad app reads these files; out of date, it would offer a prop the booth has renamed or put it somewhere else.
it.each([
  ["the catalogue", "Sources/BoothKit/Resources/catalogue.json", catalogue],
  ["the parity cases", "Tests/BoothKitTests/Fixtures/parity.json", parity],
])("%s the iPad app reads is core's own (run `pnpm ipad:assets` and commit)", async (_name, file, make) => {
  expect(await readFile(path.join(KIT, file), "utf8")).toBe(toJson(make()));
});
