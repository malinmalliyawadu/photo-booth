/**
 * The face props: a crown, glasses, a moustache, worn by every face in
 * the photos, or a mix with a different one on each guest. Like the look, a prop is a choice on the session, never a
 * change to the files: each shot keeps the faces the kiosk found in it
 * (`faces.ts`), and wherever the photos are drawn the prop is drawn on
 * those faces from the same geometry. The kiosk does it in the browser,
 * live while the guests pose and on the review; the compositor does it
 * with sharp for the print. One placement, two renderers.
 *
 * A prop is pinned to a point on the face (between the eyes, the nose,
 * the mouth), offset along the face's own axes, sized in face widths,
 * and turned with the eye line, so it tilts when the head does. What is
 * worn on the head goes by the head's own size where it was measured
 * (`Face.head`), so a bald guest's crown is not made for a head of curls.
 */
import type { Crop } from "./viewfinder";
import { HEAD_SCALE, TYPICAL_HEAD, faceAxes, type Face } from "./faces";
import {
  BEARD,
  BOW_TIE,
  BUNNY_EARS,
  CAT_EARS,
  COWBOY_HAT,
  FLOWERS,
  HALO,
  HEARTS,
  LIPS,
  MASK,
  MOUSTACHE,
  PARTY_HAT,
  SHADES,
  SPECS,
  TIARA,
  TOP_HAT,
  VEIL,
  type Art,
} from "./prop-art";
import { CROWN } from "./prop-art-files";

export type PropId =
  | "none"
  | "crown"
  | "tiara"
  | "flowers"
  | "veil"
  | "halo"
  | "tophat"
  | "cowboy"
  | "partyhat"
  | "bunny"
  | "cat"
  | "hearts"
  | "shades"
  | "specs"
  | "mask"
  | "moustache"
  | "beard"
  | "lips"
  | "bowtie";

export interface Fit {
  /** Whose size it goes by: a hat's is the head's, hair and all, where that was measured. */
  by: "face" | "head";
  /** The point on the face the prop is pinned to. */
  to: "eyes" | "nose" | "mouth";
  /** From that point, in face widths: x towards the face's right as the frame shows it, y down its length. */
  offset: { x: number; y: number };
  /** The artwork's width, in face widths. */
  width: number;
  /** The point of the artwork that goes on the pin, as fractions of the artwork. */
  pin: { x: number; y: number };
}

export interface Prop {
  id: PropId;
  /** What the chip says. */
  name: string;
  /** Null for "none". */
  art: Art | null;
  fit: Fit;
}

const NOWHERE: Fit = { by: "face", to: "eyes", offset: { x: 0, y: 0 }, width: 0, pin: { x: 0.5, y: 0.5 } };

/** Every prop the booth knows, in the order the kiosk and admin show them. */
export const PROPS: readonly Prop[] = [
  { id: "none", name: "No props", art: null, fit: NOWHERE },
  { id: "crown", name: "Crown", art: CROWN, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.35 }, width: 1.1, pin: { x: 0.5, y: 0.94 } } },
  { id: "tiara", name: "Tiara", art: TIARA, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.4 }, width: 0.95, pin: { x: 0.5, y: 0.9 } } },
  { id: "flowers", name: "Flowers", art: FLOWERS, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.4 }, width: 1.45, pin: { x: 0.5, y: 0.6 } } },
  { id: "veil", name: "Veil", art: VEIL, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.52 }, width: 1.95, pin: { x: 0.5, y: 0.13 } } },
  { id: "halo", name: "Halo", art: HALO, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.9 }, width: 0.9, pin: { x: 0.5, y: 0.5 } } },
  { id: "tophat", name: "Top hat", art: TOP_HAT, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.37 }, width: 1.15, pin: { x: 0.5, y: 0.88 } } },
  { id: "cowboy", name: "Cowboy", art: COWBOY_HAT, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.3 }, width: 1.75, pin: { x: 0.5, y: 0.88 } } },
  { id: "partyhat", name: "Party hat", art: PARTY_HAT, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.38 }, width: 0.8, pin: { x: 0.5, y: 0.9 } } },
  { id: "bunny", name: "Bunny ears", art: BUNNY_EARS, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.6 }, width: 1.5, pin: { x: 0.5, y: 0.72 } } },
  { id: "cat", name: "Cat ears", art: CAT_EARS, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.5 }, width: 1.2, pin: { x: 0.5, y: 0.62 } } },
  { id: "hearts", name: "Hearts", art: HEARTS, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0.02 }, width: 0.98, pin: { x: 0.5, y: 0.48 } } },
  { id: "shades", name: "Shades", art: SHADES, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0.02 }, width: 1.0, pin: { x: 0.5, y: 0.44 } } },
  { id: "specs", name: "Specs", art: SPECS, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, width: 0.98, pin: { x: 0.5, y: 0.52 } } },
  { id: "mask", name: "Mask", art: MASK, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, width: 1.05, pin: { x: 0.5, y: 0.46 } } },
  { id: "moustache", name: "Moustache", art: MOUSTACHE, fit: { by: "face", to: "mouth", offset: { x: 0, y: -0.1 }, width: 0.64, pin: { x: 0.5, y: 0.4 } } },
  { id: "beard", name: "Beard", art: BEARD, fit: { by: "face", to: "mouth", offset: { x: 0, y: 0 }, width: 1.12, pin: { x: 0.5, y: 0.41 } } },
  { id: "lips", name: "Lips", art: LIPS, fit: { by: "face", to: "mouth", offset: { x: 0, y: 0 }, width: 0.44, pin: { x: 0.5, y: 0.5 } } },
  { id: "bowtie", name: "Bow tie", art: BOW_TIE, fit: { by: "face", to: "mouth", offset: { x: 0, y: 0.5 }, width: 0.85, pin: { x: 0.5, y: 0.5 } } },
];

/** The ids in catalogue order, typed as a non-empty tuple for schema validators. */
export const PROP_IDS = PROPS.map((p) => p.id) as [PropId, ...PropId[]];

/** Faces as they are: what a session gets when nobody chose. */
export const DEFAULT_PROP: PropId = "none";

export function isPropId(value: unknown): value is PropId {
  return typeof value === "string" && PROP_IDS.includes(value as PropId);
}

export function propById(id: PropId): Prop {
  const prop = PROPS.find((p) => p.id === id);
  if (!prop) throw new Error(`Unknown prop "${id}"`);
  return prop;
}

/**
 * The props the booth offers, from the stored setting: anything that is
 * not a prop is dropped, duplicates collapse, the order is the
 * catalogue's. "No props" is never in the list; it is always a choice,
 * and an empty list means the booth offers none.
 */
export function offeredProps(stored: readonly unknown[]): PropId[] {
  const chosen = new Set(stored.filter(isPropId));
  return PROP_IDS.filter((id) => id !== DEFAULT_PROP && chosen.has(id));
}

/** Whether the kiosk asks: when there is a prop to wear. */
export function needsPropChoice(offered: readonly PropId[]): boolean {
  return offered.length > 0;
}

/** The kiosk's chips: no props first, then each on offer. */
export function propChoices(offered: readonly PropId[]): PropId[] {
  return [DEFAULT_PROP, ...offered.filter((id) => id !== DEFAULT_PROP)];
}

/**
 * What a session wears: one prop on everybody, or "mix", which gives
 * each guest their own, and another in every photo. "mix" is not in the
 * catalogue, because it is nothing to draw and nothing for the attendant
 * to switch on: it is there when two or more props are (`offersMix`).
 */
export type PropChoice = PropId | "mix";

export interface PropsWorn {
  prop: PropChoice;
  /**
   * For a mix, a deal for each photo: the props in the order they were
   * dealt. A guest wears the one at their seat (`Face.seat`), round again
   * past the end. Stored rather than a seed, so a change in Setup never
   * changes a session, and all dealt at the start, so what the guests
   * see in a photo's countdown is what is printed.
   */
  mix: PropId[][] | null;
}

export const NO_PROPS: PropsWorn = { prop: DEFAULT_PROP, mix: null };

/** What one photo's faces are drawn in: the one prop, or that photo's deal. */
export type Wearing = PropId | readonly PropId[];

export function wearing({ prop, mix }: PropsWorn, shot: number): Wearing {
  if (prop !== "mix") return prop;
  return mix?.length ? mix[(shot - 1) % mix.length]! : [];
}

/** What one face wears; `index` is its place in the photo, for a face with no seat. */
export function propFor(worn: Wearing, face: Pick<Face, "seat">, index: number): PropId {
  if (typeof worn === "string") return worn;
  return worn.length === 0 ? DEFAULT_PROP : worn[(face.seat ?? index) % worn.length]!;
}

export function offersMix(offered: readonly PropId[]): boolean {
  return offered.length > 1;
}

/**
 * A deal for each of `shots` photos: the props on offer shuffled, and
 * for every photo after the first turned round the guests by a different
 * amount at random, so nobody wears the same one twice until the props
 * run out. Dealt again (`before`), the first guest's first always
 * changes, so a tap never seems to do nothing. `random` is 0 up to 1, as
 * Math.random gives.
 */
export function dealProps(offered: readonly PropId[], shots: number, random: () => number, before: PropsWorn["mix"] = null): PropId[][] {
  const deal = shuffled(offered.filter((id) => id !== DEFAULT_PROP), random);
  const turns = shuffled(deal.map((_, i) => i), random);
  const again = deal.length > 1 && before?.[0]?.[0] === deal[turns[0]!] ? 1 : 0;
  return Array.from({ length: shots }, (_, shot) => {
    const turn = turns[shot % turns.length]! + again;
    return deal.map((_, seat) => deal[(seat + turn) % deal.length]!);
  });
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Props from the wire: a prop alone, or "mix" with two or more different
 * ones dealt for each photo. Null for anything else. How many photos
 * there are is the session's to check (`fitsShots`).
 */
export function parseProps(prop: unknown, mix: unknown): PropsWorn | null {
  if (prop !== "mix") return isPropId(prop) ? { prop, mix: null } : null;
  if (!Array.isArray(mix) || mix.length === 0 || !mix.every(isDeal)) return null;
  return { prop, mix };
}

function isDeal(value: unknown): value is PropId[] {
  return Array.isArray(value) && value.length > 1 && value.every(isPropId) && !value.includes(DEFAULT_PROP) && new Set(value).size === value.length;
}

/** Whether a mix has a deal for every photo; anything else fits any layout. */
export function fitsShots({ mix }: PropsWorn, shotCount: number): boolean {
  return mix === null || mix.length === shotCount;
}

/** Whether the booth offers everything in it; no props is always a choice. */
export function propsOffered({ prop, mix }: PropsWorn, offered: readonly PropId[]): boolean {
  if (prop === "mix") return mix !== null && mix.flat().every((id) => offered.includes(id));
  return prop === DEFAULT_PROP || offered.includes(prop);
}

export function sameProps(a: PropsWorn, b: PropsWorn): boolean {
  return a.prop === b.prop && (a.mix ?? []).join() === (b.mix ?? []).join();
}

/** What the attendant's list calls it. */
export function propsName(prop: PropChoice): string {
  return prop === "mix" ? "Mix of props" : propById(prop).name;
}

/**
 * Where one prop goes on one face, in the frame's pixels: the middle of
 * the artwork, its size, and its turn in degrees clockwise about its
 * middle (CSS `rotate` and sharp's `rotate` agree on the sense).
 */
export interface PropPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
}

export function placeProp(face: Face, id: PropId, frame: { width: number; height: number }): PropPlacement | null {
  const { art, fit } = propById(id);
  if (!art) return null;
  const axes = faceAxes(face, frame);
  const pin =
    fit.to === "eyes"
      ? { x: axes.x, y: axes.y }
      : { x: face[fit.to].x * frame.width, y: face[fit.to].y * frame.height };
  const cos = Math.cos(axes.angle);
  const sin = Math.sin(axes.angle);
  // Along the face: u is its right (along the eye line), v its down.
  const along = (u: number, v: number) => ({ x: u * cos - v * sin, y: u * sin + v * cos });
  const head = (fit.by === "head" && face.head) || TYPICAL_HEAD;
  const width = fit.width * axes.size * headScale(head.width / TYPICAL_HEAD.width);
  const height = (width * art.height) / art.width;
  const offset = along(fit.offset.x * axes.size, fit.offset.y * axes.size * headScale(head.top / TYPICAL_HEAD.top));
  const toMiddle = along((0.5 - fit.pin.x) * width, (0.5 - fit.pin.y) * height);
  return {
    x: pin.x + offset.x + toMiddle.x,
    y: pin.y + offset.y + toMiddle.y,
    width,
    height,
    angle: (axes.angle * 180) / Math.PI,
  };
}

function headScale(ratio: number): number {
  return Math.min(HEAD_SCALE.most, Math.max(HEAD_SCALE.least, ratio));
}

/** The axis-aligned box a placement covers once turned, in the frame's pixels. */
export function placementBounds(p: PropPlacement): { left: number; top: number; right: number; bottom: number } {
  const a = (p.angle * Math.PI) / 180;
  const halfW = (Math.abs(p.width * Math.cos(a)) + Math.abs(p.height * Math.sin(a))) / 2;
  const halfH = (Math.abs(p.width * Math.sin(a)) + Math.abs(p.height * Math.cos(a))) / 2;
  return { left: p.x - halfW, top: p.y - halfH, right: p.x + halfW, bottom: p.y + halfH };
}

/** The artwork as a URL an `<img>` can show. */
export function propImageUrl(id: PropId): string | null {
  const { art } = propById(id);
  return art ? `data:image/svg+xml,${encodeURIComponent(art.svg)}` : null;
}

/**
 * A close-up of one face for a chip: a crop of the frame with the
 * chip's aspect ratio, `zoom` face widths across, centred a little above
 * the eyes so a crown is in it as well as the chin, and kept inside the
 * frame. Fractions of the frame, like the viewfinder's crop.
 */
export function faceCrop(face: Face, frame: { width: number; height: number }, aspect: number, zoom = 2.6): Crop {
  const axes = faceAxes(face, frame);
  let width = Math.min(frame.width, axes.size * zoom);
  let height = width / aspect;
  if (height > frame.height) {
    height = frame.height;
    width = height * aspect;
  }
  const cx = axes.x;
  const cy = axes.y - 0.12 * axes.size;
  const left = Math.min(frame.width - width, Math.max(0, cx - width / 2));
  const top = Math.min(frame.height - height, Math.max(0, cy - height / 2));
  return { x: left / frame.width, y: top / frame.height, width: width / frame.width, height: height / frame.height };
}
