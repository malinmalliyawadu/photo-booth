"use client";

import { useCallback, useState } from "react";
import {
  KIOSK_IDLE_MS,
  copiesPaused,
  isFindable,
  needsPropChoice,
  printsPaused,
  sessionLink,
  type CopyBooth,
  type FilterId,
  type PoseId,
  type PropsWorn,
} from "@booth/core";
import type { Snapshot } from "@booth/db";
import { post, useSnapshot } from "@/components/use-snapshot";
import {
  AttractScreen,
  ComposingScreen,
  ConnectionBanner,
  CopiesScreen,
  DeliverScreen,
  EndedScreen,
  LiveScreen,
  PausedScreen,
  PickerScreen,
  ReadyScreen,
  ReviewScreen,
} from "./screens";
import { useFaceFinder } from "./face-finder";
import type { Progress } from "./progress";
import { useSounds } from "./sounds";
import { useIdle } from "./use-idle";
import { useIpadCamera } from "./use-ipad-camera";

/**
 * The guest-facing screen. Which screen shows is a function of the
 * snapshot; the only local state is where a guest has gone from the
 * attract loop (the layout picker, the get-ready screen for the layout
 * they picked, or the evening's prints for a copy), and the last session this screen was following, so
 * a failure can be explained before the loop comes back.
 */
export function Kiosk({ initial }: { initial: Snapshot }) {
  const { snapshot, connected } = useSnapshot(initial);
  const [away, setAway] = useState<"picker" | "ready" | "copies" | null>(null);
  /** The layout the guests are getting ready for, before the session starts. */
  const [trying, setTrying] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [followed, setFollowed] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const { session, booth, templates, components, queue } = snapshot;
  // Open for as long as the booth is in iPad mode, not just while a
  // guest is posing: see useIpadCamera.
  const camera = useIpadCamera(booth.cameraMode === "ipad");
  // The props need faces, and only the iPad looks for them: it finds
  // them live while the guests pose and in each photo it takes.
  const { finder, status: finderStatus } = useFaceFinder(booth.cameraMode === "ipad");
  const askProps = booth.cameraMode === "ipad" && needsPropChoice(booth.props) && finderStatus !== "error";
  const askPoses = booth.poseIdeas;
  // A guest's code is read by the iPad's camera, from the event's own site only.
  const guestHost = booth.cameraMode === "ipad" && snapshot.guests.kind === "on" ? snapshot.guests.host : null;
  const askReady = askPoses || askProps || guestHost !== null;
  // The screens this visit shows, for the film-frame progress: no picker
  // when the attendant locked a layout, no get-ready screen with nothing
  // to try on or take and no code to hold up.
  const stages = [...(booth.lockedTemplateId ? [] : ["layout"]), ...(askReady ? ["ready"] : []), "photos", "review", "done"];
  const progress = (stage: string): Progress => ({ at: stages.indexOf(stage) + 1, of: stages.length });
  const sounds = useSounds(booth.sounds);

  // Remember which session this screen is on. When it leaves the active
  // phases as a failure, explain before the attract loop comes back.
  if (session && session.id !== followed) {
    setFollowed(session.id);
    setAway(null);
  }
  // The review opens on the print alone only when this screen watched the
  // photos being taken: a reload on the review goes straight to the choices.
  const [phaseSeen, setPhaseSeen] = useState<string | null>(null);
  const [revealOf, setRevealOf] = useState<string | null>(null);
  const phaseKey = session ? `${session.id}:${session.phase}` : null;
  if (phaseKey !== phaseSeen) {
    const posing = phaseSeen === `${session?.id}:countdown` || phaseSeen === `${session?.id}:capturing`;
    if (session?.phase === "review" && posing) setRevealOf(`${session.id}:${session.timeoutAt}`);
    setPhaseSeen(phaseKey);
  }
  const reveal = !!session && revealOf === `${session.id}:${session.timeoutAt}`;

  // A guest who walks away from the picker, the props or the prints leaves the mirror for the next one.
  const backToAttract = useCallback(() => setAway(null), []);
  useIdle(away !== null && !session, KIOSK_IDLE_MS, backToAttract);
  const outcome = !session && followed ? snapshot.recent.find((s) => s.id === followed) : undefined;
  const ended = outcome?.phase === "failed" && dismissed !== followed ? { photosSafe: outcome.takenCount >= outcome.shotCount } : null;

  const command = useCallback(async (url: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const res = await post(url, body);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Couldn’t reach the booth. Try again in a moment.");
      }
    } catch {
      setError("Couldn’t reach the booth. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }, []);

  const start = useCallback(
    (templateId: string, props?: PropsWorn, poses: PoseId[] | null = null, guest: { code: string; name: string | null } | null = null) =>
      command("/api/sessions", { templateId, ...props, poses, guest }),
    [command],
  );
  const dismissEnded = useCallback(() => setDismissed(followed), [followed]);

  // A layout picked: on to get ready, or straight into the countdown with nothing to try.
  const pick = useCallback(
    (templateId: string) => {
      if (askReady) {
        setTrying(templateId);
        setAway("ready");
      } else void start(templateId);
    },
    [askReady, start],
  );

  // The attendant locked one layout: the first tap skips the picker.
  const tapToStart = useCallback(() => {
    if (booth.lockedTemplateId) pick(booth.lockedTemplateId);
    else setAway("picker");
  }, [booth.lockedTemplateId, pick]);

  // Back from getting ready: to the picker, or past it when the layout is locked.
  const backFromReady = useCallback(() => {
    setError(null);
    setAway(booth.lockedTemplateId ? null : "picker");
  }, [booth.lockedTemplateId]);

  const active = templates.filter((t) => t.active && (!booth.lockedTemplateId || t.id === booth.lockedTemplateId));
  const template = session ? templates.find((t) => t.id === session.templateId) : undefined;
  const copyBooth: CopyBooth = {
    guestCopyLimit: booth.guestCopyLimit,
    paperLeft: booth.paperLeft,
    inkLeft: booth.inkLeft,
    pendingPrints: queue.pendingPrints,
    printerDown: components.printer?.status === "error",
  };
  // The way in is offered once there is a print to find; the snapshot's
  // time stands in for the clock, which a render must not read.
  const anyFindable =
    booth.guestCopyLimit > 0 &&
    snapshot.recent.some((s) =>
      isFindable(
        { phase: s.phase, composed: s.thumbUrl !== null, deleted: s.deleted, createdAt: s.createdAt, guestCopies: s.guestCopies },
        new Date(snapshot.at),
      ),
    );
  // And not while nobody could have a copy (no paper, the printer down,
  // the reserve reached), so a guest never picks their print only to be
  // told no. A guest already browsing stays: their own copy can reach the
  // reserve, and the screen must not vanish under its confirmation.
  const copiesOffered = anyFindable && copiesPaused(copyBooth) === null;
  // Switched off, or the last print deleted, while a guest was browsing.
  if (away === "copies" && !anyFindable) setAway(null);

  let screen: React.ReactNode;
  // Said on the attract loop, so a group knows before they pose, not after.
  const noPrints = printsPaused(copyBooth)
    ? snapshot.qr.kind === "on"
      ? "Prints are paused for a moment. Your photos still go to the gallery."
      : "Prints are paused for a moment."
    : null;
  // Fire and forget: refused once the screen has moved on, which is fine.
  const stay = useCallback((id: string) => void post(`/api/sessions/${id}/still-here`).catch(() => undefined), []);

  if (booth.paused && !session) {
    screen = <PausedScreen />;
  } else if (ended) {
    screen = <EndedScreen photosSafe={ended.photosSafe} onDismiss={dismissEnded} />;
  } else if (!session || !template) {
    const trial = away === "ready" && askReady ? active.find((t) => t.id === trying) : undefined;
    screen = trial ? (
        <ReadyScreen
          template={trial}
          cameraMode={booth.cameraMode}
          camera={camera}
          finder={finder}
          props={askProps ? booth.props : null}
          poseIdeas={askPoses}
          guestHost={guestHost}
          sounds={sounds}
          progress={progress("ready")}
          busy={busy}
          error={error}
          onStart={(props, poses, guest) => start(trial.id, props, poses, guest)}
          onBack={backFromReady}
        />
      ) : away === "picker" ? (
        <PickerScreen templates={active} progress={progress("layout")} busy={busy} error={error} onPick={pick} onBack={backToAttract} />
      ) : away === "copies" ? (
        <CopiesScreen templates={templates} booth={copyBooth} onClose={backToAttract} />
      ) : (
        <AttractScreen
          eventName={booth.eventName}
          recent={snapshot.recent}
          templates={templates}
          stream={camera.stream}
          notice={noPrints}
          onTap={tapToStart}
          onCopies={copiesOffered ? () => setAway("copies") : undefined}
        />
      );
  } else {
    const url = (c: string) => `/api/sessions/${session.id}/${c}`;
    switch (session.phase) {
      case "countdown":
      case "capturing":
        screen = (
          <LiveScreen
            session={session}
            template={template}
            cameraMode={booth.cameraMode}
            camera={camera}
            finder={finder}
            sounds={sounds}
            onCancel={() => command(url("cancel"))}
          />
        );
        break;
      case "composing":
        screen = <ComposingScreen />;
        break;
      case "review":
        screen = (
          <ReviewScreen
            session={session}
            template={template}
            filters={booth.filters}
            props={booth.props}
            progress={progress("review")}
            reveal={reveal}
            sounds={sounds}
            busy={busy}
            onFilter={(filter: FilterId) => command(url("filter"), { filter })}
            onProp={(props: PropsWorn) => command(url("prop"), props)}
            onMirror={(mirrored: boolean) => command(url("mirror"), { mirrored })}
            onAccept={() => command(url("accept"))}
            onRetake={(shot?: number) => command(url("retake"), shot === undefined ? undefined : { shot })}
            onCancel={() => command(url("cancel"))}
            onStay={() => stay(session.id)}
          />
        );
        break;
      case "delivering":
        screen = (
          <DeliverScreen
            session={session}
            template={template}
            link={snapshot.qr.kind === "on" ? sessionLink(snapshot.qr.template, session.id) : null}
            progress={progress("done")}
            sounds={sounds}
            busy={busy}
            onDone={() => command(url("finish"))}
            onStay={() => stay(session.id)}
          />
        );
        break;
      default:
        screen = <ComposingScreen />;
    }
  }

  return (
    <main className="kiosk bg-velvet text-ivory">
      <ConnectionBanner connected={connected} />
      {screen}
    </main>
  );
}
