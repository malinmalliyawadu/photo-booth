"use client";

import { useEffect, useState } from "react";
import { Check, Printer, QrCode as QrIcon } from "lucide-react";
import type { SessionView, TemplateSummary } from "@booth/db";
import { Grain, Spotlight } from "@/components/chrome";
import { Composite, printRatio, sessionPhotos } from "@/components/composite";
import { Spinner, StillThere } from "../guards";
import { FilmProgress, type Progress } from "../progress";
import { QrCode } from "../qr-code";
import type { Sounds } from "../sounds";

/**
 * The print, as it was printed and sent, beside a gift tag with the
 * QR code to the gallery, and the print's progress in one line under
 * it. A booth with no gallery shows no tag: the print, centred, is the
 * keepsake, and the line says where it comes out.
 */
export function DeliverScreen({
  session,
  template,
  link,
  progress,
  sounds,
  onDone,
  onStay,
  busy,
}: {
  session: SessionView;
  template: TemplateSummary;
  /** The session's page on the gallery, which the QR encodes; null when the booth has none. */
  link: string | null;
  progress: Progress;
  sounds: Sounds;
  onDone: () => void;
  /** A tap in the last stretch before the screen closes: more time to scan. */
  onStay: () => void;
  busy: boolean;
}) {
  const [tapped, setTapped] = useState(false);
  const print = printLine(session);
  // The print is in the tray: the same chime as the review, so the ear learns it.
  const printed = session.print === "printed";
  useEffect(() => {
    if (printed) sounds.chime();
  }, [printed, sounds]);
  return (
    <div className="relative flex h-dvh flex-col overflow-hidden px-12 pt-safe-8 pb-safe-8" data-testid="deliver">
      <Spotlight />
      <Grain />
      <header className="relative flex items-center justify-between gap-6">
        <h1 className="display animate-rise text-[clamp(2.75rem,6vw,4.5rem)]">That’s a keeper</h1>
        <FilmProgress progress={progress} />
      </header>
      {/*
        With a QR: the print beside its tag, or over it in portrait.
        Without: the print with its line under it, the two kept together
        in the middle, however tall the screen.
      */}
      <div
        className={`relative my-6 min-h-0 flex-1 ${
          link ? "grid grid-rows-[minmax(0,1fr)_auto] items-center gap-8 landscape:grid-cols-[1.3fr_1fr] landscape:grid-rows-1 landscape:gap-10" : "flex flex-col items-center justify-center gap-6"
        }`}
      >
        <div
          className={`min-h-0 animate-rise ${link ? "h-full" : "w-full max-w-4xl shrink"}`}
          style={link ? undefined : { aspectRatio: `${printRatio(template, true)}` }}
        >
          <Composite
            template={template}
            photos={sessionPhotos(session.shots)}
            composed={session.webUrl}
            filter={session.filter}
            prop={session.prop}
            mirrored={session.mirrored}
            fit
            mat
          />
        </div>
        {link ? (
          <div className="flex animate-rise flex-col items-center gap-5" style={{ animationDelay: "140ms" }}>
            <div className="relative flex flex-col items-center rounded-2xl bg-ivory px-7 pt-7 pb-6 text-velvet shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)]">
              <span className="absolute top-1/2 -left-3 h-6 w-6 -translate-y-1/2 rounded-full bg-velvet" aria-hidden />
              <span className="absolute top-1/2 -right-3 h-6 w-6 -translate-y-1/2 rounded-full bg-velvet" aria-hidden />
              <QrCode text={link} label="QR code for your photos" className="h-[31dvh] w-[31dvh]" testId="qr" />
              <div className="mt-4 w-full border-t border-dashed border-velvet/25" aria-hidden />
              <p className="display-italic mt-4 flex items-center gap-2 text-3xl">
                <QrIcon className="h-6 w-6" /> Scan to keep them
              </p>
            </div>
            <p className="max-w-sm text-center text-lg text-ivory-soft" data-testid="gallery-line">
              {session.guestName ? (
                <>
                  Your photos will be in the gallery in a moment, under <span className="font-semibold text-ivory">{session.guestName}</span>.
                </>
              ) : (
                "Your photos will be in the gallery in a moment."
              )}
            </p>
            <p className={`flex items-center gap-2 text-xl ${print.tone}`} data-testid="print-status">
              {print.icon}
              {print.text}
            </p>
          </div>
        ) : (
          <p className={`flex animate-rise items-center gap-3 text-2xl ${print.tone}`} style={{ animationDelay: "140ms" }} data-testid="print-status">
            {print.icon}
            {print.text}
          </p>
        )}
      </div>
      <footer className="relative flex items-center justify-between gap-4">
        <div className="min-w-0">
          <StillThere session={session} message={(s) => `This screen closes in ${s}s. Tap anywhere to keep it.`} onStay={onStay} />
        </div>
        <button
          type="button"
          onClick={() => {
            setTapped(true);
            onDone();
          }}
          className="tap shrink-0"
          disabled={busy}
          data-testid="done"
        >
          {busy && tapped ? <Spinner /> : <Check className="h-8 w-8" strokeWidth={2.6} />} Done
        </button>
      </footer>
    </div>
  );
}

function printLine(session: SessionView): { text: string; tone: string; icon: React.ReactNode } {
  switch (session.print) {
    case "printed":
      return { text: "Your print is in the tray", tone: "text-sage", icon: <Check className="h-6 w-6" /> };
    case "failed":
      return { text: "The print did not come out; the attendant can print it again", tone: "text-claret", icon: <Printer className="h-6 w-6" /> };
    case "skipped":
      return { text: "The printer needs a refill; your photos are safe", tone: "text-amber", icon: <Printer className="h-6 w-6" /> };
    default:
      return {
        text: "Printing your copy",
        tone: "text-ivory-soft",
        icon: <span className="inline-block h-5 w-5 animate-spin-slow rounded-full border-2 border-velvet-edge border-t-gold" />,
      };
  }
}
