"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { FlipHorizontal2, Printer, RotateCcw, X } from "lucide-react";
import {
  cssFilter,
  faceCrop,
  filterById,
  needsFilterChoice,
  needsPropChoice,
  sameProps,
  wearing,
  type Face,
  type FilterId,
  type PropId,
  type PropsWorn,
} from "@booth/core";
import type { SessionView, ShotView, TemplateSummary } from "@booth/db";
import { Grain, Spotlight } from "@/components/chrome";
import { Composite, CoveredPhoto, FramedPhoto, sessionPhotos } from "@/components/composite";
import { Choice, PropGrid, PropSwatch, mixLine, SWATCH, TILE, TILE_ZOOM } from "../choice";
import { ConfirmTap, Spinner, StillThere } from "../guards";
import type { Sounds } from "../sounds";
import { FilmProgress, type Progress } from "../progress";

/** How long the print has the screen to itself before the choices come in. */
const REVEAL_MS = 2_000;

/**
 * It opens on the print alone, centred on its mat with the chime, for a
 * moment (`REVEAL_MS`, or until a tap): the photos are the point, and the
 * choices come in after. Only when the photos were just taken on this
 * screen, so a reload does not replay it.
 *
 * Then the photos, through the look and the props the guest picks here,
 * flipped if they want them the way the mirror showed them. A tap shows
 * at once on the print and goes to the booth; the snapshot confirms it
 * a moment later. The swatches are the first photo through each look,
 * and a close-up of the biggest face in it wearing each prop, so the
 * comparison is on the guest's own face, not a sample. With both to
 * choose from, the card switches between them; the mirror is always at
 * its foot. A photo on the print is a button: tapped, it is picked, and
 * "Retake photo n" redoes that one alone, a blink costing one countdown
 * rather than all of them.
 */
export function ReviewScreen({
  session,
  template,
  filters,
  props,
  progress,
  reveal,
  sounds,
  onFilter,
  onProp,
  onMirror,
  onAccept,
  onRetake,
  onCancel,
  onStay,
  busy,
}: {
  session: SessionView;
  template: TemplateSummary;
  /** The looks the booth offers; with one there is nothing to ask. */
  filters: FilterId[];
  /** The props the booth offers; asked only when the photos have faces to wear them. */
  props: PropId[];
  progress: Progress;
  /** The photos were just taken on this screen: open on the print alone. */
  reveal: boolean;
  sounds: Sounds;
  onFilter: (id: FilterId) => void;
  onProp: (props: PropsWorn) => void;
  onMirror: (mirrored: boolean) => void;
  onAccept: () => void;
  /** Every photo again, or with `shot` just that one. */
  onRetake: (shot?: number) => void;
  onCancel: () => void;
  /** A tap in the last stretch before the photos print as they are: more time. */
  onStay: () => void;
  busy: boolean;
}) {
  /** Which of the three ways on the guest took, so that button shows it is working. */
  const [tapped, setTapped] = useState<"accept" | "retake" | "cancel" | null>(null);
  const [revealing, setRevealing] = useState(reveal);
  /** The photo tapped on the print, to retake alone. */
  const [picked, setPicked] = useState<number | null>(null);
  const pending = (which: typeof tapped) => busy && tapped === which;
  const [chosen, setChosen] = useState<FilterId | null>(null);
  if (chosen !== null && chosen === session.filter) setChosen(null);
  const filter = chosen ?? session.filter;
  const [picking, setPicking] = useState<PropsWorn | null>(null);
  if (picking !== null && sameProps(picking, session)) setPicking(null);
  const worn = picking ?? session;
  // What the first photo, which the swatches show, is in.
  const prop = wearing(worn, 1);
  const [flipped, setFlipped] = useState<boolean | null>(null);
  if (flipped !== null && flipped === session.mirrored) setFlipped(null);
  const mirrored = flipped ?? session.mirrored;
  const sample = session.shots[0];
  const askingLook = needsFilterChoice(filters);
  const askingProps = needsPropChoice(props) && session.shots.some((s) => s.faces?.length);
  const asking = askingLook || askingProps;
  const [tab, setTab] = useState<"look" | "props">(askingLook ? "look" : "props");
  const showing = askingLook && askingProps ? tab : askingLook ? "look" : "props";
  // The mirror changes the whole photo the way a look does, so it lives
  // with the looks; the props tab keeps the height for its grid.
  const showMirror = !(askingLook && askingProps) || showing === "look";
  const look = cssFilter(filter);
  // The photos are in: a chime as the review opens.
  useEffect(() => sounds.chime(), [sounds]);
  // The print's moment, then the choices. Where the browser can, the
  // print glides from the middle into its column rather than jumping.
  useEffect(() => {
    if (!revealing) return;
    const timer = setTimeout(() => endReveal(setRevealing), REVEAL_MS);
    return () => clearTimeout(timer);
  }, [revealing]);
  const one = session.shotCount === 1;
  const pick = (shot: number) => setPicked(picked === shot ? null : shot);
  const heading = !asking ? "Here’s your photo" : showing === "look" ? "Choose your look" : "Change the props";
  const print = (
    <Composite
      template={template}
      photos={sessionPhotos(session.shots)}
      filter={filter}
      worn={worn}
      mirrored={mirrored}
      fit
      mat
      onSlot={revealing || one ? undefined : pick}
      selected={picked}
    />
  );

  if (revealing) {
    return (
      <div
        className="relative flex h-dvh flex-col items-center justify-center overflow-hidden px-12 pt-safe-8 pb-safe-8"
        data-testid="review"
        data-revealing
        data-filter={filter}
        data-prop={worn.prop}
        data-mirrored={mirrored}
        onPointerDown={() => endReveal(setRevealing)}
      >
        <Spotlight />
        <Grain />
        <div className="relative h-[78dvh] w-full animate-reveal [view-transition-name:review-print]">{print}</div>
      </div>
    );
  }

  return (
    <div
      className="relative flex h-dvh flex-col overflow-hidden px-12 pt-safe-8 pb-safe-8"
      data-testid="review"
      data-filter={filter}
      data-prop={worn.prop}
      data-mirrored={mirrored}
      data-picked={picked ?? undefined}
    >
      <Spotlight />
      <Grain />
      <header className="relative flex items-center justify-between gap-6">
        <h1 className="display animate-rise text-[clamp(2.75rem,6vw,4.5rem)]">{heading}</h1>
        <div className="flex shrink-0 items-center gap-6">
          <FilmProgress progress={progress} />
          <ConfirmTap
          onConfirm={() => {
            setTapped("cancel");
            onCancel();
          }}
          label="Start over"
          confirm="Tap again to lose these photos"
          icon={<X className="h-5 w-5" />}
          size="sm"
          disabled={busy}
          pending={pending("cancel")}
          testId="start-over"
        />
        </div>
      </header>

      {/* Landscape: the print beside the choices. Portrait: the print over them, the looks in a row of tiles. */}
      <div className="relative my-6 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-8 landscape:grid-cols-[1.4fr_1fr] landscape:grid-rows-1 landscape:gap-10">
        <div className={`min-h-0 [view-transition-name:review-print] ${reveal ? "" : "animate-rise"}`}>{print}</div>
        <div className="card flex min-h-0 animate-rise flex-col p-3" style={{ animationDelay: "120ms" }}>
          {askingLook && askingProps && (
            <div role="tablist" aria-label="Choose" className="mb-2 grid shrink-0 grid-cols-2 gap-1 rounded-xl bg-velvet p-1">
              {(["look", "props"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={showing === t}
                  onClick={() => setTab(t)}
                  data-testid={`tab-${t}`}
                  className={`rounded-lg py-2.5 text-lg font-semibold transition-colors ${
                    showing === t ? "bg-gold-tint text-ivory shadow-[inset_0_0_0_1px_var(--color-gold)]" : "text-ivory-faint"
                  }`}
                >
                  {t === "look" ? "Look" : "Props"}
                </button>
              ))}
            </div>
          )}
          <div className="flex min-h-0 flex-col overflow-y-auto">
            {askingLook && showing === "look" && (
              <div role="radiogroup" aria-label="Filter" data-testid="filters" className="flex flex-col gap-1 portrait:grid portrait:grid-cols-5">
                {filters.map((id) => (
                  <Choice
                    key={id}
                    role="radio"
                    selected={filter === id}
                    label={filterById(id).name}
                    testId={`filter-${id}`}
                    stack
                    onClick={() => {
                      setChosen(id);
                      onFilter(id);
                    }}
                  >
                    {sample && <CoveredPhoto photo={sample} box={SWATCH} look={cssFilter(id)} prop={prop} mirrored={false} />}
                  </Choice>
                ))}
              </div>
            )}
            {askingProps && showing === "props" && (
              <>
                <PropGrid
                  offered={props}
                  shots={session.shotCount}
                  worn={worn}
                  testId="props-choices"
                  onPick={(next) => {
                    setPicking(next);
                    onProp(next);
                  }}
                  swatch={(id) => <FaceSwatch shot={sample} prop={id} look={look} />}
                />
                {worn.prop === "mix" && <p className="px-3 pt-3 pb-1 text-lg text-ivory-soft">{mixLine(session.shotCount)}</p>}
              </>
            )}
          </div>
          {asking && showMirror && <div className="hairline mx-4 mt-auto mb-2 shrink-0" aria-hidden />}
          {/* The photo the way the mirror showed it: the swatch is the first shot flipped, in the chosen look. */}
          {showMirror && (
            <Choice
              role="switch"
              selected={mirrored}
              label="Mirrored"
              hint="The way you saw yourself"
              icon={<FlipHorizontal2 className="h-5 w-5" />}
              testId="mirror"
              onClick={() => {
                setFlipped(!mirrored);
                onMirror(!mirrored);
              }}
            >
              {sample && <CoveredPhoto photo={sample} box={SWATCH} look={look} prop={prop} mirrored />}
            </Choice>
          )}
        </div>
      </div>

      <footer className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 portrait:basis-full">
          <StillThere
            session={session}
            message={(s) => `Printing as it is in ${s}s. Tap for more time.`}
            onStay={onStay}
            idle={
              !one && (
                <p className="text-lg text-ivory-faint" data-testid="pick-hint">
                  {picked === null ? "Someone blinked? Tap that photo to retake just it." : `Photo ${picked} picked. Tap it again to keep it.`}
                </p>
              )
            }
          />
        </div>
        <div className="flex shrink-0 items-center gap-4">
          {picked !== null ? (
            // Picking the photo was the first tap; this is the second.
            <button
              type="button"
              onClick={() => {
                setTapped("retake");
                onRetake(picked);
              }}
              className="tap tap-ghost"
              disabled={busy}
              data-testid="retake-one"
            >
              {pending("retake") ? <Spinner ghost /> : <RotateCcw className="h-7 w-7" />} Retake photo {picked}
            </button>
          ) : (
            <ConfirmTap
              onConfirm={() => {
                setTapped("retake");
                onRetake();
              }}
              label={one ? "Retake" : `Retake all ${session.shotCount}`}
              confirm={one ? "Tap again to retake" : `Tap again to retake all ${session.shotCount}`}
              icon={<RotateCcw className="h-7 w-7" />}
              disabled={busy}
              pending={pending("retake")}
              testId="retake"
            />
          )}
          <button
            type="button"
            onClick={() => {
              setTapped("accept");
              onAccept();
            }}
            className="tap"
            disabled={busy}
            data-testid="accept"
          >
            {pending("accept") ? <Spinner /> : <Printer className="h-8 w-8" strokeWidth={2.2} />} Print it
          </button>
        </div>
      </footer>
    </div>
  );
}

/**
 * The reveal is over: the choices come in. Through a view transition
 * where the browser has one (the print glides into its column), at once
 * where it has not or the guest asked for less motion.
 */
function endReveal(setRevealing: (on: boolean) => void) {
  const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || typeof document === "undefined" || !("startViewTransition" in document)) {
    setRevealing(false);
    return;
  }
  document.startViewTransition(() => flushSync(() => setRevealing(false)));
}

/**
 * A prop on the biggest face in a photo, close up; the artwork alone
 * when the photo has no face to put it on.
 */
function FaceSwatch({ shot, prop, look }: { shot: ShotView | undefined; prop: PropId; look: string }) {
  const face = shot?.faces?.reduce<Face | null>((big, f) => (!big || f.box.width > big.box.width ? f : big), null);
  if (!shot?.width || !shot.height || !face) return <PropSwatch prop={prop} />;
  const frame = { width: shot.width, height: shot.height };
  return (
    <FramedPhoto
      photo={{ ...shot, ...frame }}
      crop={faceCrop(face, frame, TILE.width / TILE.height, TILE_ZOOM)}
      look={look}
      prop={prop}
      mirrored={false}
    />
  );
}
