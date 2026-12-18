"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { cssFilter, poseById, poseImageUrl, type CameraMode } from "@booth/core";
import type { SessionView, TemplateSummary } from "@booth/db";
import { CoveredPhoto, sessionPhotos } from "@/components/composite";
import { CameraPreview } from "../camera-preview";
import { useCountdown } from "../countdown";
import type { FaceFinder } from "../face-finder";
import { ConfirmTap } from "../guards";
import type { Sounds } from "../sounds";
import type { IpadCamera } from "../use-ipad-camera";
import { useIpadCapture } from "../use-ipad-capture";

/** The thumbnails of the photos taken so far, along the foot. */
const THUMB_BOX = { width: 4, height: 3 };

/**
 * Posing. The viewfinder fills the screen, cropped to the slot; the
 * countdown is a numeral inside an aperture ring that drains to zero;
 * the photos already taken collect as small prints along the foot. A
 * session that took the pose ideas has this shot's idea across the top,
 * from the first tick until the photo is taken.
 */
export function LiveScreen({
  session,
  template,
  cameraMode,
  camera,
  finder,
  sounds,
  onCancel,
}: {
  session: SessionView;
  template: TemplateSummary;
  cameraMode: CameraMode;
  camera: IpadCamera;
  /** Finds the faces for the props, live and in each photo as it is taken; null until it loads. */
  finder: FaceFinder | null;
  sounds: Sounds;
  onCancel: () => void;
}) {
  const left = useCountdown(session.phase === "countdown" ? session.countdownEndsAt : null);
  // "Hold still" from the moment the digits hit zero: the camera fires
  // then (the iPad) or a beat later (the worker), and the guest should
  // already be frozen for it.
  const capturing = session.phase === "capturing" || (session.phase === "countdown" && left === 0);
  const ipad = cameraMode === "ipad";
  const video = useRef<HTMLVideoElement>(null);
  const { flash, error: captureError } = useIpadCapture(ipad, session, video, finder);
  const photos = sessionPhotos(session.shots);
  const freshShot = session.shots.at(-1);
  const cameraError = ipad ? (captureError ?? (camera.health.status === "error" ? camera.health.detail : null)) : null;
  // The guest poses through the filter and the props they picked. Both
  // are on the preview only: the frame the iPad reads from the video
  // underneath is the camera's own, and the file stays that way.
  const look = cssFilter(session.filter);
  const pose = session.poses ? poseById(session.poses[session.shot - 1] ?? session.poses[0]!) : null;

  // A tick on every second of the countdown, the shutter at its zero.
  const counting = session.phase === "countdown" && !capturing ? left : 0;
  useEffect(() => {
    if (counting > 0) sounds.tick(counting === 1);
  }, [counting, sounds]);
  const shot = capturing ? session.shot : 0;
  useEffect(() => {
    if (shot > 0) sounds.shutter();
  }, [shot, sounds]);

  return (
    <div
      className="relative flex h-dvh flex-col overflow-hidden"
      data-testid="live"
      data-phase={session.phase}
      data-filter={session.filter}
      data-prop={session.prop}
      data-mirrored={session.mirrored}
    >
      <div className="absolute inset-0">
        <CameraPreview cameraMode={cameraMode} camera={camera} finder={finder} slots={template.slots} shot={session.shot} prop={session.prop} look={look} videoRef={video} />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(13,10,15,0.6)_0%,rgba(13,10,15,0)_28%,rgba(13,10,15,0)_62%,rgba(13,10,15,0.8)_100%)]" />
      </div>

      {ipad ? (
        flash.state === "on" ? (
          <div className="pointer-events-none absolute inset-0 z-20 bg-white" data-testid="flash" />
        ) : flash.state === "fading" ? (
          <div key={`flash-${flash.count}`} className="pointer-events-none absolute inset-0 z-20 animate-flash bg-white" />
        ) : null
      ) : (
        session.phase === "capturing" && <div key={`flash-${session.shot}`} className="pointer-events-none absolute inset-0 z-20 animate-flash bg-ivory" />
      )}

      {/*
        The count on the left, Start over on the right, the pose idea
        between them on its own backing; in portrait there is no room
        between, so the idea takes a row of its own under them.
      */}
      <header className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-5 px-16 pt-safe-8 landscape:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <p className="display animate-fade text-4xl whitespace-nowrap" data-testid="shot-label">
          {session.redo ? `Photo ${session.shot} again` : `Photo ${session.shot} of ${session.shotCount}`}
        </p>
        {pose && (
          <div
            key={session.shot}
            className="col-span-2 row-start-2 flex animate-rise items-center gap-5 justify-self-center rounded-2xl bg-velvet/65 py-4 pr-7 pl-4 ring-1 ring-ivory/10 backdrop-blur-md landscape:col-span-1 landscape:col-start-2 landscape:row-start-1 landscape:max-w-[44rem]"
            data-testid="pose"
            data-pose={pose.id}
          >
            <img src={poseImageUrl(pose.id)} alt="" className="h-24 w-24 shrink-0" draggable={false} />
            <div className="min-w-0">
              <p className="eyebrow">Pose idea</p>
              <p className="display-italic mt-2 text-[clamp(2.5rem,4.5vw,3.75rem)] leading-[1.02] text-balance text-gold-bright">{pose.title}</p>
              <p className="mt-2 text-xl text-ivory-soft">{pose.hint}</p>
            </div>
          </div>
        )}
        <div className="col-start-2 row-start-1 justify-self-end landscape:col-start-3">
          <ConfirmTap onConfirm={onCancel} label="Start over" confirm="Tap again to stop" icon={<X className="h-5 w-5" />} size="sm" testId="start-over" />
        </div>
      </header>

      {/* The numerals and "Hold still" are drawn for the eye; this says them for a screen reader. */}
      <p className="sr-only" aria-live="assertive" aria-atomic data-testid="countdown-announcer">
        {capturing ? "Hold still" : left > 0 ? String(left) : ""}
      </p>

      <div className="relative z-10 flex flex-1 items-center justify-center">
        {capturing ? (
          <p
            className="display-italic animate-tick text-[clamp(4.5rem,11vw,9rem)] text-ivory [text-shadow:0_6px_40px_rgba(0,0,0,0.6)]"
            data-testid="hold-still"
          >
            Hold still
          </p>
        ) : left > 0 && session.countdownEndsAt ? (
          <div className="relative flex h-[60dvh] w-[60dvh] items-center justify-center">
            <Ring key={session.countdownEndsAt} endsAt={session.countdownEndsAt} seconds={session.countdownSeconds} />
            <span
              key={left}
              className="display animate-tick text-[34dvh] leading-none text-ivory [text-shadow:0_8px_50px_rgba(0,0,0,0.7)]"
              data-testid="countdown"
            >
              {left}
            </span>
          </div>
        ) : null}
      </div>

      <footer className="relative z-10 flex items-end justify-between gap-6 px-16 pb-safe-8">
        <div className="flex items-end gap-4">
          {Array.from({ length: session.shotCount }, (_, i) => i + 1).map((n) =>
            // The photo being redone shows as the one to take, not the old frame.
            photos[n] && !(session.redo && n === session.shot) ? (
              <div
                key={n}
                className={`mat mat-thin h-24 w-32 p-1 ${freshShot?.shot === n ? "animate-rise" : ""}`}
                style={{ transform: `rotate(${n % 2 ? -1.5 : 1.5}deg)` }}
              >
                <div className="relative h-full w-full overflow-hidden">
                  <CoveredPhoto photo={photos[n]} box={THUMB_BOX} look={look} prop={session.prop} mirrored={session.mirrored} />
                </div>
              </div>
            ) : (
              <div
                key={n}
                className={`flex h-24 w-32 items-center justify-center rounded-sm ring-1 ${
                  n === session.shot ? "ring-gold/80 bg-gold/10" : "ring-ivory/25"
                }`}
              >
                <span className={`display text-2xl ${n === session.shot ? "text-gold" : "text-ivory/45"}`}>{n}</span>
              </div>
            ),
          )}
        </div>
        {cameraError && (
          <p className="max-w-md rounded-xl bg-claret-tint px-4 py-2 text-claret" role="alert" data-testid="camera-error">
            {cameraError}
          </p>
        )}
      </footer>
    </div>
  );
}

/**
 * The aperture ring around the numeral. One CSS animation per
 * countdown (the parent keys it by the deadline), started part-way
 * through so it is in step with the controller's clock, drains the
 * stroke from full to empty.
 */
function Ring({ endsAt, seconds }: { endsAt: string; seconds: number }) {
  const r = 47;
  const length = 2 * Math.PI * r;
  // How far into the countdown this ring is mounted (a reload mid-count lands part-way).
  const [elapsed] = useState(() => Math.max(0, Date.now() - (Date.parse(endsAt) - seconds * 1000)));
  return (
    <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90 text-gold" aria-hidden>
      <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="0.5" className="opacity-25" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeDasharray={length}
        className="animate-drain drop-shadow-[0_0_6px_rgba(217,181,106,0.6)]"
        style={{ "--ring-length": `${length}`, animationDuration: `${seconds}s`, animationDelay: `${-elapsed / 1000}s` } as React.CSSProperties}
      />
    </svg>
  );
}

