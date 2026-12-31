/**
 * What a look does by place rather than by colour, with sharp: the glow,
 * the light leak, the vignette and the grain, over a photo already cropped,
 * flopped and graded, in the order and by the amounts the iPad app and the
 * browser draw them (`Finish`), from the same pictures.
 */
import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { GLOW_RADIUS, type Finish, type FinishPicture, type Size } from "@booth/core";

const PICTURES = path.resolve(import.meta.dirname, "../../core/looks");

/** `photo` is raw sRGB, three channels; the result is the same size. */
export async function drawFinish(photo: Buffer, size: Size, finish: Finish): Promise<Buffer> {
  const raw = { width: size.width, height: size.height, channels: 3 as const };
  const longest = Math.max(size.width, size.height);
  const layers: OverlayOptions[] = [];
  const lay = async (name: FinishPicture, strength: number | undefined, blend: "screen" | "over") => {
    if (!strength) return;
    const picture = sharp(path.join(PICTURES, `${name}.png`)).ensureAlpha();
    const sized =
      name === "grain"
        ? picture.resize(longest, longest).extract({
            left: Math.floor((longest - size.width) / 2),
            top: Math.floor((longest - size.height) / 2),
            width: size.width,
            height: size.height,
          })
        : picture.resize(size.width, size.height, { fit: "fill" });
    const { data } = await sized.linear([1, 1, 1, strength], [0, 0, 0, 0]).raw().toBuffer({ resolveWithObject: true });
    layers.push({ input: data, raw: { ...raw, channels: 4 }, blend });
  };

  let lit = photo;
  if (finish.glow) {
    const blurred = await sharp(photo, { raw }).blur(longest * GLOW_RADIUS).raw().toBuffer();
    lit = Buffer.allocUnsafe(photo.length);
    // Screened over, at the glow's strength.
    for (let i = 0; i < lit.length; i++) lit[i] = Math.round(255 - (255 - photo[i]!) * (1 - (blurred[i]! / 255) * finish.glow));
  }
  await lay("leak", finish.leak, "screen");
  await lay("vignette", finish.vignette, "over");
  await lay("grain", finish.grain, "over");
  if (layers.length === 0) return lit;
  return sharp(lit, { raw }).composite(layers).removeAlpha().raw().toBuffer();
}
