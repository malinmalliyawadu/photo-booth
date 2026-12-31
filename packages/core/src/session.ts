/**
 * The session state machine.
 *
 * A session is one visit to the booth: a guest picks a layout, poses
 * through a countdown once per photo slot, sees the result, and gets a
 * print and a QR code. This module decides what happens next; it never
 * touches the database, the camera or the clock. The booth app and the
 * worker both call `transition`, persist the state it returns and enqueue
 * the effects as jobs, so the two processes cannot disagree about what a
 * session is allowed to do.
 *
 *   countdown ─(countdown_elapsed)─▶ capturing ─(shot_taken)─▶ countdown (next shot)
 *                                        │                 └─▶ review (last shot, or the one redone)
 *                                        └─(shot_failed)─▶ countdown (retry) | failed
 *   review ─(filter_chosen | prop_chosen | mirror_chosen | still_here)─▶ review
 *          ├─(retake)─▶ countdown (shot 1)
 *          ├─(retake shot n)─▶ countdown (shot n, redo)
 *          └─(accepted | timed_out)─▶ composing ─(composed)─▶ delivering ─(finished | timed_out)─▶ done
 *                                               └─(compose_failed | timed_out)─▶ failed
 *   delivering ─(still_here)─▶ delivering
 *
 * The review comes before the compositor because the review is where
 * the guest settles the look, the props and the mirror: the browser
 * draws the photos under the layout with each choice as it is made, and
 * the print and web JPEGs are made once, from what was accepted. The
 * props are first picked before posing (the session starts with them,
 * so the guests see them live), and may be changed on the review.
 *
 * Timing events (`countdown_elapsed`, `timed_out`) carry the phase and
 * shot they were armed for, and a timeout its deadline too, and are
 * ignored when the session has moved on or the deadline was pushed back
 * (`still_here`), so a stale job is harmless.
 *
 * A retake of one photo (a blink in photo 2) redoes that shot alone:
 * the session counts down to it with `redo` set, the new frame replaces
 * the old one, and the guest is back on the review. The other photos
 * are never touched, so the old frame stays until the new one lands,
 * and a redo the camera cannot take returns to the review with the
 * photos as they were, not to a failed session. Command events (`accepted`, `cancelled`
 * ...) in the wrong phase are refused, so a double tap cannot skip a step.
 */

import { DEFAULT_FILTER, type FilterId } from "./filters";
import { NO_PROPS, fitsShots, type PropChoice, type PropId, type PropsWorn } from "./props";

export type Phase =
  | "countdown"
  | "capturing"
  | "composing"
  | "review"
  | "delivering"
  | "done"
  | "abandoned"
  | "failed";

export type PrintStatus = "pending" | "printing" | "printed" | "failed" | "skipped";

export interface SessionState {
  phase: Phase;
  /** How many shots the layout needs. */
  shotCount: number;
  /** The shot being counted down to or captured, 1-based. */
  shot: number;
  /** Shots safely on disk, in order: `takenCount` of `shotCount`. */
  takenCount: number;
  /** Failed attempts at the current shot. */
  attempts: number;
  /** Seconds of countdown before each shot. */
  countdownSeconds: number;
  /** When the current countdown fires, ISO 8601, or null outside `countdown`. */
  countdownEndsAt: string | null;
  /**
   * When the phase's timeout moves the session along, ISO 8601, or null
   * in a phase without one. The kiosk warns before it, and a guest still
   * there pushes it back (`still_here`).
   */
  timeoutAt: string | null;
  /** Null until the photos are put together and the print is queued. */
  print: PrintStatus | null;
  /** Why the session failed or was abandoned, for the admin page. */
  reason: string | null;
  /** The look on the photos, chosen on the review screen; the camera's colours until then. */
  filter: FilterId;
  /** What the faces in the photos wear: picked before posing, changeable on the review screen. */
  prop: PropChoice;
  /** A deal for each photo when `prop` is "mix", else null (`PropsWorn`). */
  mix: PropId[][] | null;
  /** The photos drawn flipped, the way the mirror showed the guest; chosen on the review screen. */
  mirrored: boolean;
  /**
   * The countdown is to redo `shot` alone, from the review: the other
   * photos are kept, and the review comes back once it is taken.
   */
  redo: boolean;
}

export type SessionEvent =
  | { type: "countdown_elapsed"; shot: number }
  | { type: "shot_taken"; shot: number }
  | { type: "shot_failed"; shot: number; reason: string }
  | { type: "composed" }
  | { type: "compose_failed"; reason: string }
  | { type: "accepted" }
  /** Every photo again, or with `shot` just that one. */
  | { type: "retake"; shot?: number }
  | { type: "filter_chosen"; filter: FilterId }
  | { type: "prop_chosen"; props: PropsWorn }
  | { type: "mirror_chosen"; mirrored: boolean }
  /** A guest tapped the review or the QR screen as its timeout drew near: more time. */
  | { type: "still_here" }
  | { type: "print_started" }
  | { type: "printed" }
  | { type: "print_failed"; reason: string }
  | { type: "print_skipped"; reason: string }
  | { type: "finished" }
  | { type: "cancelled"; reason: string }
  /** `at` is the deadline the timeout was armed for; jobs from before deadlines were kept have none. */
  | { type: "timed_out"; phase: Phase; shot: number; at?: string };

/**
 * What the caller must make happen. Each becomes a job for the worker;
 * `at` is when the job becomes due.
 */
export type Effect =
  | { kind: "countdown"; shot: number; at: Date }
  | { kind: "capture"; shot: number }
  | { kind: "compose" }
  | { kind: "print" }
  | { kind: "sync" }
  | { kind: "timeout"; phase: Phase; shot: number; at: Date };

export type Transition =
  | { ok: true; state: SessionState; effects: Effect[]; stale: false }
  | { ok: true; state: SessionState; effects: []; stale: true }
  | { ok: false; reason: string };

/** How many times one shot may fail before the session gives up. */
export const MAX_SHOT_ATTEMPTS = 3;

/** Phases the booth is busy in: at most one session is active at a time. */
export const ACTIVE_PHASES: readonly Phase[] = [
  "countdown",
  "capturing",
  "composing",
  "review",
  "delivering",
];

/**
 * How long each phase may sit before the machine moves it along. A
 * capture that has not landed is retried; a guest who walked away from
 * the review still gets their print and their photos; a QR screen
 * nobody dismissed returns to the attract loop.
 */
export const TIMEOUTS_MS = {
  capturing: 20_000,
  composing: 60_000,
  review: 60_000,
  delivering: 90_000,
} as const;

/**
 * The kiosk's own screens before a session (the layout picker, the
 * evening's prints) go back to the attract loop after this long
 * untouched, so a guest who walks away leaves the mirror for the next.
 */
export const KIOSK_IDLE_MS = 60_000;

/**
 * How long before the review or the QR screen moves on that the kiosk
 * says so, with a tap for more time: what happens next (the print goes
 * as it is, the screen closes) is never a surprise to a guest who is
 * still deciding or still scanning.
 */
export const TIMEOUT_WARNING_MS = 15_000;

/** Phases a guest can ask for more time in. */
const EXTENDABLE: readonly Phase[] = ["review", "delivering"];

/**
 * The whole seconds left before the session moves on, while the kiosk
 * should be warning about it, or null: outside the last
 * `TIMEOUT_WARNING_MS`, or in a phase where nobody is deciding anything.
 */
export function timeoutWarning(state: Pick<SessionState, "phase" | "timeoutAt">, now: Date): number | null {
  if (!state.timeoutAt || !EXTENDABLE.includes(state.phase)) return null;
  const left = new Date(state.timeoutAt).getTime() - now.getTime();
  if (left > TIMEOUT_WARNING_MS) return null;
  return Math.max(0, Math.ceil(left / 1000));
}

export function isActivePhase(phase: Phase): boolean {
  return ACTIVE_PHASES.includes(phase);
}

export function beginSession(
  input: { shotCount: number; countdownSeconds: number; filter?: FilterId; props?: PropsWorn },
  now: Date,
): { state: SessionState; effects: Effect[] } {
  if (!Number.isInteger(input.shotCount) || input.shotCount < 1) {
    throw new Error(`A layout needs at least one shot, got ${input.shotCount}`);
  }
  const state: SessionState = {
    phase: "countdown",
    shotCount: input.shotCount,
    shot: 1,
    takenCount: 0,
    attempts: 0,
    countdownSeconds: input.countdownSeconds,
    countdownEndsAt: null,
    timeoutAt: null,
    print: null,
    reason: null,
    filter: input.filter ?? DEFAULT_FILTER,
    ...(input.props ?? NO_PROPS),
    mirrored: false,
    redo: false,
  };
  return armCountdown(state, 1, now);
}

export function transition(state: SessionState, event: SessionEvent, now: Date): Transition {
  switch (event.type) {
    case "countdown_elapsed": {
      if (state.phase !== "countdown" || state.shot !== event.shot) return stale(state);
      const [next, guard] = withTimeout({ ...state, phase: "capturing", countdownEndsAt: null }, now);
      return ok(next, [{ kind: "capture", shot: state.shot }, guard]);
    }

    case "shot_taken": {
      if (state.phase !== "capturing" || state.shot !== event.shot) {
        return refuse(`shot ${event.shot} taken in ${describe(state)}`);
      }
      // The one photo redone replaces the old one; the rest were kept.
      if (state.redo) {
        const [next, guard] = withTimeout({ ...state, phase: "review", redo: false, attempts: 0 }, now);
        return ok(next, [guard]);
      }
      const takenCount = state.takenCount + 1;
      if (takenCount < state.shotCount) {
        return armCountdownTransition({ ...state, takenCount, attempts: 0 }, state.shot + 1, now);
      }
      const [next, guard] = withTimeout({ ...state, phase: "review", takenCount, attempts: 0 }, now);
      return ok(next, [guard]);
    }

    case "shot_failed": {
      if (state.phase !== "capturing" || state.shot !== event.shot) return stale(state);
      return retryOrFail(state, event.reason, now);
    }

    case "composed": {
      if (state.phase !== "composing") return refuse(`composed in ${describe(state)}`);
      return deliver(state, now);
    }

    case "compose_failed": {
      if (state.phase !== "composing") return stale(state);
      return ok({ ...state, phase: "failed", timeoutAt: null, reason: event.reason }, []);
    }

    case "accepted": {
      if (state.phase !== "review") return refuse(`accepted in ${describe(state)}`);
      return compose(state, now);
    }

    case "retake": {
      if (state.phase !== "review") return refuse(`retake in ${describe(state)}`);
      if (event.shot === undefined) return armCountdownTransition({ ...state, takenCount: 0, attempts: 0 }, 1, now);
      if (!Number.isInteger(event.shot) || event.shot < 1 || event.shot > state.shotCount) {
        return refuse(`retake of photo ${event.shot} in ${describe(state)}`);
      }
      return armCountdownTransition({ ...state, attempts: 0, redo: true }, event.shot, now);
    }

    // The guest compares the looks and the props on the review screen,
    // and flips the photos to match the mirror they posed in. Once
    // accepted the photos are put together with what was chosen, so no
    // more changes.
    case "filter_chosen": {
      if (state.phase !== "review") return refuse(`filter chosen in ${describe(state)}`);
      return ok({ ...state, filter: event.filter }, []);
    }

    case "prop_chosen": {
      if (state.phase !== "review") return refuse(`props chosen in ${describe(state)}`);
      if (!fitsShots(event.props, state.shotCount)) return refuse(`a mix for ${event.props.mix?.length} photos in ${describe(state)}`);
      return ok({ ...state, ...event.props }, []);
    }

    case "mirror_chosen": {
      if (state.phase !== "review") return refuse(`mirror chosen in ${describe(state)}`);
      return ok({ ...state, mirrored: event.mirrored }, []);
    }

    // The kiosk warns before the review prints as it is, or the QR
    // screen closes; a tap then is a guest still deciding or scanning,
    // and gets the phase's full time again. The old timeout job is left
    // to arrive, and is stale against the new deadline.
    case "still_here": {
      if (!EXTENDABLE.includes(state.phase)) return refuse(`more time asked for in ${describe(state)}`);
      const [next, guard] = withTimeout(state, now);
      return ok(next, [guard]);
    }

    // A print takes most of a minute and the guest may tap Done long
    // before it is out, so the print's progress is recorded whatever the
    // phase: it follows `print`, not the screen.
    case "print_started": {
      if (state.print !== "pending") return stale(state);
      return ok({ ...state, print: "printing" }, []);
    }

    case "printed":
    case "print_failed":
    case "print_skipped": {
      if (state.print !== "pending" && state.print !== "printing") return stale(state);
      const print = event.type === "printed" ? "printed" : event.type === "print_failed" ? "failed" : "skipped";
      return ok({ ...state, print }, []);
    }

    case "finished": {
      if (state.phase !== "delivering") return refuse(`finished in ${describe(state)}`);
      return ok({ ...state, phase: "done", timeoutAt: null }, []);
    }

    case "cancelled": {
      if (!isActivePhase(state.phase)) return refuse(`cancelled in ${describe(state)}`);
      return ok({ ...state, phase: "abandoned", countdownEndsAt: null, timeoutAt: null, redo: false, reason: event.reason }, []);
    }

    case "timed_out": {
      if (state.phase !== event.phase || state.shot !== event.shot) return stale(state);
      // Armed for a deadline a guest has since pushed back.
      if (event.at !== undefined && state.timeoutAt !== null && event.at !== state.timeoutAt) return stale(state);
      switch (state.phase) {
        case "capturing":
          return retryOrFail(state, "the camera did not answer in time", now);
        case "composing":
          return ok({ ...state, phase: "failed", timeoutAt: null, reason: "compositing did not finish in time" }, []);
        case "review":
          return compose(state, now);
        case "delivering":
          return ok({ ...state, phase: "done", timeoutAt: null }, []);
        default:
          return stale(state);
      }
    }
  }
}

/** The look is settled: the worker puts the print and web JPEGs together. */
function compose(state: SessionState, now: Date): Transition {
  const [next, guard] = withTimeout({ ...state, phase: "composing" }, now);
  return ok(next, [{ kind: "compose" }, guard]);
}

function deliver(state: SessionState, now: Date): Transition {
  const [next, guard] = withTimeout({ ...state, phase: "delivering", print: "pending" }, now);
  return ok(next, [{ kind: "print" }, { kind: "sync" }, guard]);
}

function retryOrFail(state: SessionState, reason: string, now: Date): Transition {
  const attempts = state.attempts + 1;
  // Every photo is still on disk: give up on the redo, keep the old one.
  if (attempts >= MAX_SHOT_ATTEMPTS && state.redo) {
    const [next, guard] = withTimeout({ ...state, phase: "review", redo: false, attempts: 0, countdownEndsAt: null }, now);
    return ok(next, [guard]);
  }
  if (attempts >= MAX_SHOT_ATTEMPTS) {
    return ok(
      { ...state, phase: "failed", countdownEndsAt: null, timeoutAt: null, attempts, reason },
      [],
    );
  }
  return armCountdownTransition({ ...state, attempts }, state.shot, now);
}

function armCountdown(state: SessionState, shot: number, now: Date) {
  const at = new Date(now.getTime() + state.countdownSeconds * 1000);
  const next: SessionState = {
    ...state,
    phase: "countdown",
    shot,
    countdownEndsAt: at.toISOString(),
    timeoutAt: null,
  };
  return { state: next, effects: [{ kind: "countdown" as const, shot, at }] };
}

function armCountdownTransition(state: SessionState, shot: number, now: Date): Transition {
  const { state: next, effects } = armCountdown(state, shot, now);
  return ok(next, effects);
}

/** The state with its phase's deadline set, and the timeout job that guards it. */
function withTimeout(state: SessionState, now: Date): [SessionState, Effect] {
  const phase = state.phase as keyof typeof TIMEOUTS_MS;
  const at = new Date(now.getTime() + TIMEOUTS_MS[phase]);
  return [{ ...state, timeoutAt: at.toISOString() }, { kind: "timeout", phase, shot: state.shot, at }];
}

function describe(state: SessionState): string {
  return `${state.phase} (shot ${state.shot} of ${state.shotCount})`;
}

function ok(state: SessionState, effects: Effect[]): Transition {
  return { ok: true, state, effects, stale: false };
}

function stale(state: SessionState): Transition {
  return { ok: true, state, effects: [], stale: true };
}

function refuse(reason: string): Transition {
  return { ok: false, reason };
}
