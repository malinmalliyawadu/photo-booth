import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { PROP_ART_MODULE, propArt, propArtModule } from "./prop-art";

it("the props drawn as SVG files are what core holds (run `pnpm props` and commit)", async () => {
  expect(await readFile(PROP_ART_MODULE, "utf8")).toBe(await propArtModule());
});

it("crops to the drawing and shortens the ids", async () => {
  const art = await propArt(
    `<svg viewBox="0 0 100 100" fill="none"><!-- made by --><defs><linearGradient id="paint0_long"><stop stop-color="#fff"/></linearGradient></defs>
      <path d="M20 40H80V60H20Z" fill="url(#paint0_long)"/></svg>`,
    "a.svg",
  );
  expect(art).toMatchObject({ width: 60, height: 20 });
  expect(art.svg).toContain('viewBox="20 40 60 20"');
  expect(art.svg).toContain('fill="url(#p0)"');
  expect(art.svg).not.toContain("paint0_long");
});

it("refuses what the kiosk and the print would draw differently", async () => {
  await expect(propArt(`<svg viewBox="0 0 9 9"><text>Hi</text></svg>`, "a.svg")).rejects.toThrow("text");
  await expect(propArt(`<svg viewBox="0 0 9 9"><path d="M0 0H9V9Z" filter="url(#f)"/></svg>`, "a.svg")).rejects.toThrow("filter");
  await expect(propArt(`<svg viewBox="0 0 9 9"></svg>`, "a.svg")).rejects.toThrow("nothing");
});
