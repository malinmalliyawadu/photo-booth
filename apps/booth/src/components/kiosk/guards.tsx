"use client";

import { useEffect, useRef, useState } from "react";
import { Hourglass } from "lucide-react";
import { TIMEOUT_WARNING_MS, timeoutWarning } from "@booth/core";
import type { SessionView } from "@booth/db";

/** How long a first tap on a button that throws photos away waits for the second. */
const ARM_MS = 3000;

/**
 * A button that throws the photos away (start over, retake) takes two
 * taps: the first turns it claret and asks again, and lets go after
 * three seconds. A stray finger, or the back of a hand holding a drink,
 * costs nothing; a guest who means it taps twice. Keyboards and screen
 * readers get the same two steps, with the question as the button's name.
 */
export function ConfirmTap({
  onConfirm,
  label,
  confirm,
  icon,
  size = "lg",
  disabled,
  pending,
  testId,
}: {
  onConfirm: () => void;
  label: string;
  /** What the button says once armed: the question, in the guest's words. */
  confirm: string;
  icon: React.ReactNode;
  size?: "lg" | "sm";
  disabled?: boolean;
  /** This button's command is on its way: a spinner in place of the icon. */
  pending?: boolean;
  testId?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), ARM_MS);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <button
      type="button"
      onClick={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
      className={`tap tap-ghost ${size === "sm" ? "tap-sm" : ""} ${armed ? "tap-armed" : ""}`}
      style={{ "--arm-ms": `${ARM_MS}ms` } as React.CSSProperties}
      disabled={disabled}
      data-testid={testId}
      data-armed={armed}
    >
      {pending ? <Spinner size={size} ghost /> : icon} {armed ? confirm : label}
    </button>
  );
}

/** In place of a button's icon while its command is on its way. */
export function Spinner({ size = "lg", ghost = false }: { size?: "lg" | "sm"; ghost?: boolean }) {
  return (
    <span
      aria-hidden
      className={`inline-block animate-spin-slow rounded-full border-[2.5px] ${size === "sm" ? "h-5 w-5" : "h-7 w-7"} ${
        ghost ? "border-ivory/25 border-t-ivory" : "border-velvet/25 border-t-velvet"
      }`}
    />
  );
}

/**
 * The last stretch before the review prints as it is, or the QR screen
 * closes: a line saying so, and a gold hairline draining along the foot
 * of the screen. Any tap on the screen then asks for the phase's full
 * time again, once per deadline; nothing shows before the stretch, so a
 * guest is never hurried while they have time.
 */
export function StillThere({
  session,
  message,
  onStay,
  idle = null,
}: {
  session: SessionView;
  message: (seconds: number) => string;
  onStay: () => void;
  /** What sits in its place until the warning: the warning outranks it. */
  idle?: React.ReactNode;
}) {
  const now = useClock(session.timeoutAt);
  const left = now ? timeoutWarning(session, now) : null;
  const warning = left !== null;
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!warning) return;
    const stay = () => {
      if (asked.current === session.timeoutAt) return;
      asked.current = session.timeoutAt;
      onStay();
    };
    window.addEventListener("pointerdown", stay);
    return () => window.removeEventListener("pointerdown", stay);
  }, [warning, session.timeoutAt, onStay]);
  if (!warning || !now || !session.timeoutAt) return <>{idle}</>;
  const share = Math.max(0, Math.min(1, (new Date(session.timeoutAt).getTime() - now.getTime()) / TIMEOUT_WARNING_MS));
  return (
    <>
      <p className="flex animate-rise items-center gap-3 rounded-full bg-velvet/70 py-3 pr-6 pl-4 text-xl text-ivory-soft ring-1 ring-gold/40 backdrop-blur" role="status" data-testid="still-there">
        <Hourglass className="h-6 w-6 shrink-0 text-gold" />
        {message(left)}
      </p>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-[3px]" aria-hidden>
        <div className="mx-auto h-full bg-gold shadow-[0_0_14px_rgba(217,181,106,0.7)] transition-[width] duration-300 ease-linear" style={{ width: `${share * 100}%` }} />
      </div>
    </>
  );
}

/** The time, a few times a second, while there is a deadline to count to; null before the first tick. */
function useClock(deadline: string | null): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    if (!deadline) return;
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [deadline]);
  return deadline ? now : null;
}
