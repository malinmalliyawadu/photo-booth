/**
 * The face props: a crown, glasses, a moustache, worn by every face in
 * the photos, or a mix with a different one on each guest. Like the look, a prop is a choice on the session, never a
 * change to the files: each shot keeps the faces the kiosk found in it
 * (`faces.ts`), and wherever the photos are drawn the prop is drawn on
 * those faces from the same geometry. The iPad app does it live while the
 * guests pose and on the review, the admin page and the slideshow in the
 * browser, the compositor with sharp for the print. One placement
 * (BoothKit's is held to this one), three renderers.
 *
 * A prop is pinned to a point on the face (between the eyes, the nose,
 * the mouth), offset along the face's own axes, sized in face widths,
 * and turned with the eye line, so it tilts when the head does. What is
 * worn on the head goes by the head's own size where it was measured
 * (`Face.head`), so a bald guest's crown is not made for a head of curls.
 */
import type { Crop } from "./viewfinder";
import { HEAD_SCALE, TYPICAL_HEAD, faceAxes, type Face, type Turn } from "./faces";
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

/**
 * Where a 3D model goes. The same as a drawing's fit, with how far behind
 * the face the pin is, in face widths, since that is what a turned head
 * swings sideways. The artwork is a square picture of the model from the
 * side the camera sees (`viewOf`), its pin always at the same place in it.
 */
export interface ModelFit extends Fit {
  depth: number;
}

export interface Prop {
  id: PropId;
  /** What the chip says. */
  name: string;
  /** The drawing; null for "none". */
  art: Art | null;
  fit: Fit;
  /** For a prop that is a 3D model (`scripts/prop-models`), which is worn in place of the drawing. */
  model?: ModelFit;
}

const NOWHERE: Fit = { by: "face", to: "eyes", offset: { x: 0, y: 0 }, width: 0, pin: { x: 0.5, y: 0.5 } };

/** Every prop the booth knows, in the order the kiosk and admin show them. */
export const PROPS: readonly Prop[] = [
  { id: "none", name: "No props", art: null, fit: NOWHERE },
  { id: "crown", name: "Crown", art: CROWN, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.35 }, width: 1.1, pin: { x: 0.5, y: 0.94 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.33 }, depth: 0.53, width: 1.7, pin: { x: 0.5, y: 0.5 } } },
  { id: "tiara", name: "Tiara", art: TIARA, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.4 }, width: 0.95, pin: { x: 0.5, y: 0.9 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.4 }, depth: 0.53, width: 1.6, pin: { x: 0.5, y: 0.44 } } },
  { id: "flowers", name: "Flowers", art: FLOWERS, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.4 }, width: 1.45, pin: { x: 0.5, y: 0.6 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.42 }, depth: 0.53, width: 1.9, pin: { x: 0.5, y: 0.42 } } },
  { id: "veil", name: "Veil", art: VEIL, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.52 }, width: 1.95, pin: { x: 0.5, y: 0.13 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.52 }, depth: 0.53, width: 3, pin: { x: 0.5, y: 0.26 } } },
  { id: "halo", name: "Halo", art: HALO, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.9 }, width: 0.9, pin: { x: 0.5, y: 0.5 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.88 }, depth: 0.53, width: 1.5, pin: { x: 0.5, y: 0.5 } } },
  { id: "tophat", name: "Top hat", art: TOP_HAT, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.37 }, width: 1.15, pin: { x: 0.5, y: 0.88 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.36 }, depth: 0.53, width: 2.05, pin: { x: 0.5, y: 0.56 } } },
  { id: "cowboy", name: "Cowboy", art: COWBOY_HAT, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.3 }, width: 1.75, pin: { x: 0.5, y: 0.88 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.32 }, depth: 0.53, width: 2.2, pin: { x: 0.5, y: 0.46 } } },
  { id: "partyhat", name: "Party hat", art: PARTY_HAT, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.38 }, width: 0.8, pin: { x: 0.5, y: 0.9 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.52 }, depth: 0.47, width: 2, pin: { x: 0.5, y: 0.68 } } },
  { id: "bunny", name: "Bunny ears", art: BUNNY_EARS, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.6 }, width: 1.5, pin: { x: 0.5, y: 0.72 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.6 }, depth: 0.41, width: 2.4, pin: { x: 0.5, y: 0.5 } } },
  { id: "cat", name: "Cat ears", art: CAT_EARS, fit: { by: "head", to: "eyes", offset: { x: 0, y: -0.5 }, width: 1.2, pin: { x: 0.5, y: 0.62 } }, model: { by: "head", to: "eyes", offset: { x: 0, y: -0.5 }, depth: 0.41, width: 1.8, pin: { x: 0.5, y: 0.46 } } },
  { id: "hearts", name: "Hearts", art: HEARTS, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0.02 }, width: 0.98, pin: { x: 0.5, y: 0.48 } }, model: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, depth: 0, width: 1.85, pin: { x: 0.5, y: 0.5 } } },
  { id: "shades", name: "Shades", art: SHADES, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0.02 }, width: 1.0, pin: { x: 0.5, y: 0.44 } }, model: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, depth: 0, width: 1.85, pin: { x: 0.5, y: 0.5 } } },
  { id: "specs", name: "Specs", art: SPECS, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, width: 0.98, pin: { x: 0.5, y: 0.52 } }, model: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, depth: 0, width: 1.85, pin: { x: 0.5, y: 0.5 } } },
  { id: "mask", name: "Mask", art: MASK, fit: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, width: 1.05, pin: { x: 0.5, y: 0.46 } }, model: { by: "face", to: "eyes", offset: { x: 0, y: 0 }, depth: 0, width: 1.6, pin: { x: 0.5, y: 0.5 } } },
  { id: "moustache", name: "Moustache", art: MOUSTACHE, fit: { by: "face", to: "mouth", offset: { x: 0, y: -0.1 }, width: 0.64, pin: { x: 0.5, y: 0.4 } }, model: { by: "face", to: "mouth", offset: { x: 0, y: -0.1 }, depth: 0, width: 1.2, pin: { x: 0.5, y: 0.5 } } },
  { id: "beard", name: "Beard", art: BEARD, fit: { by: "face", to: "mouth", offset: { x: 0, y: 0 }, width: 1.12, pin: { x: 0.5, y: 0.41 } }, model: { by: "face", to: "mouth", offset: { x: 0, y: 0 }, depth: 0, width: 1.6, pin: { x: 0.5, y: 0.44 } } },
  { id: "lips", name: "Lips", art: LIPS, fit: { by: "face", to: "mouth", offset: { x: 0, y: 0 }, width: 0.44, pin: { x: 0.5, y: 0.5 } }, model: { by: "face", to: "mouth", offset: { x: 0, y: 0 }, depth: 0, width: 1, pin: { x: 0.5, y: 0.5 } } },
  { id: "bowtie", name: "Bow tie", art: BOW_TIE, fit: { by: "face", to: "mouth", offset: { x: 0, y: 0.5 }, width: 0.85, pin: { x: 0.5, y: 0.5 } }, model: { by: "face", to: "mouth", offset: { x: 0, y: 0.4 }, depth: 0.2, width: 1.4, pin: { x: 0.5, y: 0.5 } } },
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

/**
 * What a session wears: one prop on everybody, or "mix", which gives
 * each guest their own, and another in every photo. "mix" is not in the
 * catalogue, because it is nothing to draw and nothing for the attendant
 * to switch on: the app offers it, and deals it, when two or more props are.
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

/** What the attendant's list calls it. */
export function propsName(prop: PropChoice): string {
  return prop === "mix" ? "Mix of props" : propById(prop).name;
}

/** The turns the models are photographed at, in degrees: every `step` as far as `most` either way. */
export const VIEWS = { yaw: { step: 6, most: 36 }, pitch: { step: 10, most: 20 } } as const;

/** Every picture there is of a model, by name. */
export const VIEW_NAMES: readonly string[] = angles(VIEWS.pitch).flatMap((pitch) => angles(VIEWS.yaw).map((yaw) => `${yaw}_${pitch}`));

/** A model from the front with nothing round it, for a chip or a tile: no guest's view. */
export const CHIP = "chip";

/** The picture of a model for a head turned like this: the nearest, and past the last the last. */
export function viewOf(turn: Turn | undefined): string {
  return `${nearestAngle(turn?.yaw ?? 0, VIEWS.yaw)}_${nearestAngle(turn?.pitch ?? 0, VIEWS.pitch)}`;
}

interface Angles {
  step: number;
  most: number;
}

function angles({ step, most }: Angles): number[] {
  return Array.from({ length: (2 * most) / step + 1 }, (_, i) => i * step - most);
}

/** Halves round up, as they do in Swift's `(x + 0.5).rounded(.down)`; never minus zero, which would be another name. */
function nearestAngle(degrees: number, { step, most }: Angles): number {
  return Math.floor(within(degrees, most) / step + 0.5) * step + 0;
}

function within(degrees: number, most: number): number {
  return Math.min(most, Math.max(-most, degrees));
}

/**
 * Where one prop goes on one face, in the frame's pixels: the middle of
 * the artwork, its size, and its turn in degrees clockwise about its
 * middle (CSS `rotate` and sharp's `rotate` agree on the sense).
 */
export interface PropPlacement {
  /** Which picture of a model; null for a drawing, which has the one. */
  view: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
}

export function placeProp(face: Face, prop: PropId | Prop, frame: { width: number; height: number }): PropPlacement | null {
  const { art, model, fit: drawn } = typeof prop === "string" ? propById(prop) : prop;
  if (!art) return null;
  const fit = model ?? drawn;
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
  const wider = headScale(head.width / TYPICAL_HEAD.width);
  const width = fit.width * axes.size * wider;
  const height = model ? width : (width * art.height) / art.width;
  const from = { x: fit.offset.x, y: fit.offset.y * headScale(head.top / TYPICAL_HEAD.top) };
  const to = model ? swung(from, model.depth * wider, face.turn) : from;
  const offset = along(to.x * axes.size, to.y * axes.size);
  const toMiddle = along((0.5 - fit.pin.x) * width, (0.5 - fit.pin.y) * height);
  return {
    view: model ? viewOf(face.turn) : null,
    x: pin.x + offset.x + toMiddle.x,
    y: pin.y + offset.y + toMiddle.y,
    width,
    height,
    angle: (axes.angle * 180) / Math.PI,
  };
}

/**
 * Where a point of the head is seen once the head is turned: `at` along
 * the face as an offset is, `depth` behind it. The head turns about the
 * eyes, whose place the photo gives, so the top of a head that looks down
 * comes forward and the hat with it. No further than the pictures go.
 */
function swung(at: { x: number; y: number }, depth: number, turn: Turn | undefined): { x: number; y: number } {
  if (!turn) return at;
  const yaw = (within(turn.yaw, VIEWS.yaw.most) * Math.PI) / 180;
  const pitch = (within(turn.pitch, VIEWS.pitch.most) * Math.PI) / 180;
  const back = depth * Math.cos(pitch) + at.y * Math.sin(pitch);
  return { x: at.x * Math.cos(yaw) - back * Math.sin(yaw), y: at.y * Math.cos(pitch) - depth * Math.sin(pitch) };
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

/** The file of a model's picture, under wherever they are kept: `packages/core/props`, and `/props` on the booth. */
export function propViewFile(id: PropId, view: string): string {
  return `${id}/${view}.webp`;
}

/** The artwork as a URL an `<img>` can show: for a model the picture placed (`PropPlacement.view`), or its chip. */
export function propImageUrl(prop: PropId | Prop, view: string | null = null): string | null {
  const { id, art, model } = typeof prop === "string" ? propById(prop) : prop;
  if (model) return `/props/${propViewFile(id, view ?? CHIP)}`;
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
