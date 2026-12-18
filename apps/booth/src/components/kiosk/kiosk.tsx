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
  type PropId,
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
  PosesScreen,
  PropsScreen,
  ReviewScreen,
} from "./screens";
import { useFaceFinder } from "./face-finder";
import { useSounds } from "./sounds";
import { useIdle } from "./use-idle";
import { useIpadCamera } from "./use-ipad-camera";

/**
 * The guest-facing screen. Which screen shows is a function of the
 * snapshot; the only local state is where a guest has gone from the
 * attract loop (the layout picker, the pose ideas and the props for the
 * layout they picked, or the evening's prints for a copy), what they
 * chose on the way, and the last session this screen was following, so
 * a failure can be explained before the loop comes back.
 */
export function Kiosk({ initial }: { initial: Snapshot }) {
  const { snapshot, connected } = useSnapshot(initial);
  const [away, setAway] = useState<"picker" | "poses" | "props" | "copies" | null>(null);
  /** The layout the guests are getting ready for, before the session starts. */
  const [trying, setTrying] = useState<string | null>(null);
  /** The pose ideas they took on the way to the props, or none. */
  const [ideas, setIdeas] = useState<PoseId[] | null>(null);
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
  const steps = 3 + (askPoses ? 1 : 0) + (askProps ? 1 : 0);
  const sounds = useSounds(booth.sounds);

  // Remember which session this screen is on. When it leaves the active
  // phases as a failure, explain before the attract loop comes back.
  if (session && session.id !== followed) {
    setFollowed(session.id);
    setAway(null);
  }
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
        setError(data.error ?? "Couldn't reach the booth. Try again in a moment.");
      }
    } catch {
      setError("Couldn't reach the booth. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }, []);

  const start = useCallback(
    (templateId: string, prop?: PropId, poses: PoseId[] | null = null) => command("/api/sessions", { templateId, prop, poses }),
    [command],
  );
  const dismissEnded = useCallback(() => setDismissed(followed), [followed]);

  // A layout picked: on to the pose ideas, the props, or straight into the countdown.
  const pick = useCallback(
    (templateId: string) => {
      setIdeas(null);
      if (askPoses || askProps) {
        setTrying(templateId);
        setAway(askPoses ? "poses" : "props");
      } else void start(templateId);
    },
    [askPoses, askProps, start],
  );

  // The ideas taken or declined: on to the props, or into the countdown with them.
  const choosePoses = useCallback(
    (poses: PoseId[] | null) => {
      setIdeas(poses);
      if (askProps) setAway("props");
      else if (trying) void start(trying, undefined, poses);
    },
    [askProps, start, trying],
  );

  // The attendant locked one layout: the first tap skips the picker.
  const tapToStart = useCallback(() => {
    if (booth.lockedTemplateId) pick(booth.lockedTemplateId);
    else setAway("picker");
  }, [booth.lockedTemplateId, pick]);

  // Back from the pose ideas: to the picker, or past it when the layout is locked.
  const backFromPoses = useCallback(() => {
    setError(null);
    setAway(booth.lockedTemplateId ? null : "picker");
  }, [booth.lockedTemplateId]);

  // Back from the props: to the pose ideas when they were asked, else as above.
  const backFromProps = useCallback(() => {
    setError(null);
    setAway(askPoses ? "poses" : booth.lockedTemplateId ? null : "picker");
  }, [askPoses, booth.lockedTemplateId]);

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
    screen = <PausedScreen eventName={booth.eventName} />;
  } else if (ended) {
    screen = <EndedScreen photosSafe={ended.photosSafe} onDismiss={dismissEnded} />;
  } else if (!session || !template) {
    const trial = (away === "poses" && askPoses) || (away === "props" && askProps) ? active.find((t) => t.id === trying) : undefined;
    screen =
      trial && away === "poses" ? (
        <PosesScreen
          template={trial}
          cameraMode={booth.cameraMode}
          camera={camera}
          finder={finder}
          step={{ n: 2, of: steps }}
          next={askProps ? "props" : "countdown"}
          busy={busy}
          error={error}
          onChoose={choosePoses}
          onBack={backFromPoses}
        />
      ) : trial ? (
        <PropsScreen
          template={trial}
          offered={booth.props}
          camera={camera}
          finder={finder}
          step={{ n: askPoses ? 3 : 2, of: steps }}
          busy={busy}
          error={error}
          onStart={(prop) => start(trial.id, prop, ideas)}
          onBack={backFromProps}
        />
      ) : away === "picker" ? (
        <PickerScreen templates={active} step={{ n: 1, of: steps }} busy={busy} error={error} onPick={pick} onBack={backToAttract} />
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
            step={{ n: steps, of: steps }}
            sounds={sounds}
            busy={busy}
            onFilter={(filter: FilterId) => command(url("filter"), { filter })}
            onProp={(prop: PropId) => command(url("prop"), { prop })}
            onMirror={(mirrored: boolean) => command(url("mirror"), { mirrored })}
            onAccept={() => command(url("accept"))}
            onRetake={() => command(url("retake"))}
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
