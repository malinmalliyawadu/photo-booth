"use client";

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Shuffle, Sparkles } from "lucide-react";
import { planPoses, poseById, poseImageUrl, propById, propChoices, type CameraMode, type PoseId, type PropId } from "@booth/core";
import type { TemplateSummary } from "@booth/db";
import { Grain, Spotlight } from "@/components/chrome";
import { CameraPreview } from "../camera-preview";
import { PropSwatch, PropTile } from "../choice";
import type { FaceFinder } from "../face-finder";
import { GuestTagLine } from "../guest-tag";
import { FilmProgress, type Progress } from "../progress";
import type { Sounds } from "../sounds";
import { tagOf, useGuestTag } from "../use-guest-tag";
import type { IpadCamera } from "../use-ipad-camera";

/**
 * Between the layout and the countdown, one screen to get ready in: the
 * viewfinder the guests are about to pose in, with the props worn live
 * as they tap them, and a switch for pose ideas, one per photo, laid
 * under the viewfinder where the guests are already looking.
 * One tap starts the countdown with whatever is on. Nothing is stored
 * until then; the review lets them change the props after.
 *
 * A guest can also hold up the QR code from their invitation, and the
 * photos go to the gallery under their name.
 *
 * Each part is there only when the booth offers it: the props need the
 * iPad's face finder, the ideas need the attendant to have them on, the
 * codes need the iPad's camera and a gallery that knows them. The
 * ideas start off, because a group that knows what to do should not
 * wait out the seconds added for reading them.
 */
export function ReadyScreen({
  template,
  cameraMode,
  camera,
  finder,
  props,
  poseIdeas,
  guestHost,
  sounds,
  progress,
  busy,
  error,
  onStart,
  onBack,
}: {
  template: TemplateSummary;
  cameraMode: CameraMode;
  camera: IpadCamera;
  finder: FaceFinder | null;
  /** The props to try on, or null when there are none to offer. */
  props: PropId[] | null;
  /** Whether the booth offers pose ideas. */
  poseIdeas: boolean;
  /** The site whose codes tag the photos, or null when the booth reads none. */
  guestHost: string | null;
  sounds: Sounds;
  progress: Progress;
  busy: boolean;
  error: string | null;
  onStart: (prop: PropId | undefined, poses: PoseId[] | null, guest: { code: string; name: string | null } | null) => void;
  onBack: () => void;
}) {
  const choices = props ? propChoices(props) : [];
  // The first prop on, so the guests see what this is the moment they arrive.
  const [prop, setProp] = useState<PropId>(choices[1] ?? choices[0] ?? "none");
  const [ideas, setIdeas] = useState(false);

  const video = useRef<HTMLVideoElement>(null);
  const { tag, clear } = useGuestTag(video, guestHost);
  // Heard as well as seen: the guest is looking at their phone.
  const read = tag.status === "known" || tag.status === "unavailable";
  useEffect(() => {
    if (read) sounds.tick(true);
  }, [read, sounds]);

  // The most faces seen at once; the plan is for that many, or for
  // anyone while nobody has been seen (another camera, nobody in the
  // frame yet), so a face lost for a moment does not reshuffle it.
  const [people, setPeople] = useState(0);
  const seen = useCallback((count: number) => setPeople((most) => Math.max(most, count)), []);
  const headcount = people === 0 ? null : Math.min(people, 3);
  const [plan, setPlan] = useState<{ for: number | null; poses: PoseId[] }>(() => ({ for: null, poses: planPoses(template.shotCount, null, Math.random) }));
  if (plan.for !== headcount) setPlan({ for: headcount, poses: planPoses(template.shotCount, headcount, Math.random) });
  const shuffle = () => setPlan({ for: headcount, poses: planPoses(template.shotCount, headcount, Math.random) });
  const counting = cameraMode === "ipad" && finder !== null;

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden px-12 pt-safe-8 pb-safe-8" data-testid="ready" data-prop={props ? prop : undefined} data-ideas={ideas}>
      <Spotlight />
      <Grain />
      <header className="relative flex items-center justify-between gap-6">
        <h1 className="display animate-rise text-[clamp(2.75rem,6vw,4.5rem)]">{props ? "Try on some props" : "Ready when you are"}</h1>
        <div className="flex shrink-0 items-center gap-6">
          <FilmProgress progress={progress} />
          <button type="button" onClick={onBack} className="tap tap-ghost tap-sm" disabled={busy}>
            <ArrowLeft className="h-6 w-6" /> Back
          </button>
        </div>
      </header>
      {error && (
        <p className="relative mt-5 rounded-2xl bg-claret-tint px-6 py-4 text-xl text-claret" role="alert">
          {error}
        </p>
      )}

      {/*
        Landscape: the viewfinder and the props side by side. Portrait:
        the viewfinder over the props, which lie in two rows of seven.
        The ideas sit under the viewfinder, never over the faces in it.
      */}
      <div className={`relative my-6 grid min-h-0 flex-1 gap-8 ${props ? "grid-rows-[minmax(0,1fr)_auto] landscape:grid-cols-[1.4fr_1fr] landscape:grid-rows-1 landscape:gap-10" : ""}`}>
        <div className="relative flex min-h-0 animate-rise flex-col overflow-hidden rounded-2xl bg-velvet shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)]">
          <div className="min-h-0 flex-1">
            <CameraPreview
              cameraMode={cameraMode}
              camera={camera}
              finder={finder}
              slots={template.slots}
              shot={1}
              prop={props ? prop : "none"}
              look="none"
              videoRef={video}
              onPeople={poseIdeas ? seen : undefined}
            />
          </div>
          {guestHost !== null && <GuestTagLine tag={tag} onClear={clear} disabled={busy} />}
          {poseIdeas && ideas && (
            <div className="shrink-0 border-t border-ivory/10 px-4 pt-3 pb-4">
              <div className="mb-3 flex items-center justify-between gap-4 pl-1">
                <p className="text-lg text-ivory-soft" data-testid="headcount">
                  {counting && people > 0 && <span className="text-gold">{people === 1 ? "Just you" : `${people} of you`} · </span>}
                  {template.shotCount === 1 ? "An idea for your photo" : "One idea per photo"}
                </p>
                <button type="button" onClick={shuffle} className="tap tap-ghost tap-sm shrink-0" disabled={busy} data-testid="shuffle">
                  <Shuffle className="h-5 w-5" /> Other ideas
                </button>
              </div>
              <ol className="flex gap-2" data-testid="pose-plan">
                {plan.poses.map((id, i) => {
                  const pose = poseById(id);
                  const alone = plan.poses.length === 1;
                  // Four ideas share the row, so a card that is narrow (portrait, or beside the props) puts its figure over the title, giving the words the card's whole width.
                  const stacked = alone
                    ? { card: "", title: "" }
                    : props
                      ? {
                          card: "portrait:flex-col portrait:gap-1.5 portrait:px-2 portrait:pt-2.5 portrait:pb-3 portrait:text-center landscape:flex-col landscape:gap-1.5 landscape:px-2 landscape:pt-2.5 landscape:pb-3 landscape:text-center",
                          title: "portrait:block landscape:block",
                        }
                      : { card: "portrait:flex-col portrait:gap-1.5 portrait:px-2 portrait:pt-2.5 portrait:pb-3 portrait:text-center", title: "portrait:block" };
                  return (
                    <li
                      key={`${i}-${id}`}
                      className={`flex min-w-0 flex-1 animate-rise items-center gap-3 rounded-xl bg-velvet-lifted py-2 pr-3 pl-2 ${stacked.card}`}
                      style={{ animationDelay: `${i * 60}ms` }}
                      data-testid={`pose-idea-${i + 1}`}
                      data-pose={id}
                    >
                      <img src={poseImageUrl(id)} alt="" className={`shrink-0 ${alone ? "h-16 w-16" : "h-12 w-12"}`} draggable={false} />
                      <span className="min-w-0">
                        {/*
                          Numbered the way the picker numbers its layouts: the photo it is for, in gold, then the idea.
                          Beside the figure the numeral hangs, so a second line keeps under the title; under it, the two run on as one centred line.
                        */}
                        <span className={`flex items-baseline leading-[1.1] text-balance ${alone ? "text-2xl" : "text-xl"} ${stacked.title}`}>
                          {!alone && <span className="display me-1.5 text-gold">{i + 1}</span>}
                          <span className="display-italic min-w-0">{pose.title}</span>
                        </span>
                        {alone && <span className="mt-1 block text-base text-ivory-soft">{pose.hint}</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>
        {props && (
          <div className="card flex min-h-0 animate-rise flex-col p-3" style={{ animationDelay: "120ms" }}>
            <p className="px-3 pt-2 pb-3 text-lg text-ivory-soft">Everyone in the photo wears them. You can change them after.</p>
            <div role="radiogroup" aria-label="Props" data-testid="prop-choices" className="grid min-h-0 grid-cols-7 content-start gap-1 overflow-y-auto landscape:grid-cols-4">
              {choices.map((id) => (
                <PropTile key={id} selected={prop === id} label={propById(id).name} testId={`prop-${id}`} onClick={() => setProp(id)}>
                  <PropSwatch prop={id} />
                </PropTile>
              ))}
            </div>
          </div>
        )}
      </div>

      <footer className="relative flex items-center justify-between gap-4">
        {poseIdeas ? (
          <button
            type="button"
            role="switch"
            aria-checked={ideas}
            onClick={() => setIdeas(!ideas)}
            className={`flex items-center gap-4 rounded-full py-3 pr-4 pl-6 text-xl font-semibold transition-colors ${
              ideas ? "bg-gold-tint text-ivory shadow-[inset_0_0_0_1px_var(--color-gold)]" : "text-ivory-soft ring-1 ring-ivory/20 ring-inset"
            }`}
            disabled={busy}
            data-testid="pose-ideas"
          >
            <Sparkles className="h-6 w-6 text-gold" /> Pose ideas
            <span className="switch" aria-checked={ideas} aria-hidden />
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={() => onStart(props ? prop : undefined, poseIdeas && ideas ? plan.poses : null, tagOf(tag))}
          className="tap"
          disabled={busy}
          data-testid="start"
        >
          <Camera className="h-8 w-8" strokeWidth={2.2} /> Start the countdown
        </button>
      </footer>
    </div>
  );
}
