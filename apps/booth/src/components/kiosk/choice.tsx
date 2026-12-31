"use client";

/* eslint-disable @next/next/no-img-element */
import { Check, Shuffle, Smile } from "lucide-react";
import { dealProps, offersMix, propById, propChoices, propImageUrl, type PropId, type PropsWorn } from "@booth/core";

/** A swatch's shape: `Choice` draws it 4.75rem by 3.5rem. */
export const SWATCH = { width: 4.75, height: 3.5 };
/** A `PropTile`'s swatch shape: wide enough that a row cut short beside the viewfinder shows there are more. */
export const TILE = { width: 4, height: 2.5 };
/** Face widths across a swatch, far enough back for the halo and the bow tie. */
export const TILE_ZOOM = 3.5;

/**
 * One choice on the kiosk: a swatch of the guest's own photo the way
 * this option would show it (or the prop's artwork, before there is a
 * photo), with its name beside it, and a check (a radio) or a switch at
 * the end of the row. The review screen's looks, props and mirror, and
 * the props before posing.
 */
export function Choice({
  role,
  selected,
  label,
  hint,
  icon,
  testId,
  stack = false,
  onClick,
  children,
}: {
  role: "radio" | "switch";
  selected: boolean;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  testId: string;
  /** In portrait, a tile (the swatch over the name, the check on its corner) for a row of them. */
  stack?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      onClick={onClick}
      data-testid={testId}
      className={`relative flex min-h-[4.6rem] w-full shrink-0 items-center gap-4 rounded-xl px-3 py-2 text-left transition-[background,transform] duration-150 active:scale-[0.985] ${
        selected ? "bg-gold-tint shadow-[inset_0_0_0_1px_var(--color-gold)]" : "active:bg-velvet-lifted"
      } ${stack ? "portrait:min-h-0 portrait:min-w-0 portrait:flex-col portrait:gap-1.5 portrait:p-1.5 portrait:text-center" : ""}`}
    >
      <div
        className={`relative h-14 w-[4.75rem] shrink-0 overflow-hidden rounded-md bg-velvet-lifted shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)] ${
          stack ? "portrait:aspect-[4.75/3.5] portrait:h-auto portrait:w-full" : ""
        }`}
      >
        {children}
      </div>
      <span className={`min-w-0 flex-1 ${stack ? "portrait:w-full portrait:flex-none" : ""}`}>
        <span
          className={`flex items-center gap-2 text-xl font-semibold ${selected ? "text-ivory" : "text-ivory-soft"} ${
            stack ? "portrait:block portrait:truncate portrait:px-0.5 portrait:text-base portrait:leading-tight" : ""
          }`}
        >
          {icon}
          {label}
        </span>
        {hint && <span className="mt-0.5 block text-base text-ivory-faint">{hint}</span>}
      </span>
      {role === "radio" ? (
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
            selected ? "bg-gold text-velvet" : "ring-1 ring-ivory/30"
          } ${stack ? `portrait:absolute portrait:top-3 portrait:right-3 portrait:h-6 portrait:w-6 ${selected ? "" : "portrait:hidden"}` : ""}`}
          aria-hidden
        >
          {selected && <Check className={`h-5 w-5 ${stack ? "portrait:h-4 portrait:w-4" : ""}`} strokeWidth={3} />}
        </span>
      ) : (
        <span className="switch" aria-checked={selected} aria-hidden />
      )}
    </button>
  );
}

/** A prop's artwork on its own, for a swatch when there is no photo of the guest to show it on. */
export function PropSwatch({ prop }: { prop: PropId }) {
  const url = propImageUrl(prop);
  return (
    <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_40%,#3a2d3f_0%,#1a1320_100%)] p-1.5">
      {url ? <img src={url} alt="" className="max-h-full max-w-full" draggable={false} /> : <Smile className="h-7 w-7 text-ivory-faint" strokeWidth={1.4} />}
    </div>
  );
}

/** What a mix does, beside the tile that deals it. */
export function mixLine(shots: number): string {
  return shots === 1 ? "A different one for each of you. Tap Mix again to swap them round." : "A new one for each of you in every photo. Tap Mix again to swap them round.";
}

/** Three of the props on offer from across the catalogue, for the tile that mixes them. */
function MixSwatch({ offered }: { offered: readonly PropId[] }) {
  const some = [...new Set([offered[0]!, offered[Math.floor(offered.length / 2)]!, offered.at(-1)!])];
  return (
    <div className="relative h-full w-full bg-[radial-gradient(ellipse_at_50%_40%,#3a2d3f_0%,#1a1320_100%)]">
      {some.map((id, i) => (
        <img
          key={id}
          src={propImageUrl(id)!}
          alt=""
          className={`absolute h-[46%] w-[46%] object-contain ${["top-[7%] left-[4%]", "top-[7%] right-[4%]", "bottom-[5%] left-[16%]"][i]}`}
          draggable={false}
        />
      ))}
    </div>
  );
}

/**
 * The props to choose from: none, a mix when there are two to mix, then
 * each on offer. A tap on the mix deals it; another deals it again.
 */
export function PropGrid({
  offered,
  shots,
  worn,
  testId,
  onPick,
  swatch,
}: {
  offered: readonly PropId[];
  /** How many photos the layout takes: a mix is dealt for each. */
  shots: number;
  worn: PropsWorn;
  testId: string;
  onPick: (props: PropsWorn) => void;
  swatch: (prop: PropId) => React.ReactNode;
}) {
  const [none, ...rest] = propChoices(offered);
  const tile = (id: PropId) => (
    <PropTile key={id} selected={worn.prop === id} label={propById(id).name} testId={`prop-${id}`} onClick={() => onPick({ prop: id, mix: null })}>
      {swatch(id)}
    </PropTile>
  );
  return (
    <div role="radiogroup" aria-label="Props" data-testid={testId} className="grid min-h-0 grid-cols-7 content-start gap-1 overflow-y-auto landscape:grid-cols-4">
      {tile(none!)}
      {offersMix(offered) && (
        <PropTile
          selected={worn.prop === "mix"}
          label="Mix"
          testId="prop-mix"
          onClick={() => onPick({ prop: "mix", mix: dealProps(offered, shots, Math.random, worn.mix) })}
        >
          <MixSwatch offered={offered} />
          {worn.prop === "mix" && (
            <span className="absolute right-1 bottom-1 flex h-6 w-6 items-center justify-center rounded-full bg-gold text-velvet" aria-hidden>
              <Shuffle className="h-3.5 w-3.5" strokeWidth={2.6} />
            </span>
          )}
        </PropTile>
      )}
      {rest.map(tile)}
    </div>
  );
}

/**
 * One prop as a tile: its swatch above its name. Props are things to
 * look at, and seven of them fit a grid where seven rows would not.
 */
function PropTile({
  selected,
  label,
  testId,
  onClick,
  children,
}: {
  selected: boolean;
  label: string;
  testId: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      data-testid={testId}
      className={`flex min-w-0 flex-col gap-1.5 rounded-xl p-1.5 transition-[background,transform] duration-150 active:scale-[0.97] ${
        selected ? "bg-gold-tint shadow-[inset_0_0_0_1px_var(--color-gold)]" : "active:bg-velvet-lifted"
      }`}
    >
      <div className="relative aspect-[4/2.5] w-full overflow-hidden rounded-md bg-velvet-lifted shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)]">{children}</div>
      <span className={`line-clamp-2 px-0.5 text-center text-base leading-tight font-semibold text-balance ${selected ? "text-ivory" : "text-ivory-soft"}`}>{label}</span>
    </button>
  );
}
