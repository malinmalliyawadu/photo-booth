"use client";

import { QrCode, UserRound, X } from "lucide-react";
import { Spinner } from "./guards";
import type { GuestTagState } from "./use-guest-tag";

/**
 * The line under the viewfinder that says a code can be held up, and
 * then whose photos these will be. Always as tall as two lines, so
 * nothing moves under the guests' fingers when their name comes in.
 * Once read, the code should go away: it is the guest's own link, and
 * held up through the countdown it would be in a photo everyone sees.
 */
export function GuestTagLine({ tag, onClear, disabled }: { tag: GuestTagState; onClear: () => void; disabled: boolean }) {
  const tagged = tag.status === "known" || tag.status === "unavailable";
  return (
    <div
      className={`flex min-h-[4.5rem] shrink-0 items-center gap-3 border-t px-5 py-2 text-lg leading-snug transition-colors ${
        tagged ? "border-gold/40 bg-gold-tint text-ivory" : "border-ivory/10 text-ivory-soft"
      }`}
      data-testid="guest-tag"
      data-status={tag.status}
    >
      {tag.status === "checking" ? (
        <Spinner size="sm" ghost />
      ) : tagged ? (
        <UserRound className="h-6 w-6 shrink-0 text-gold" />
      ) : (
        <QrCode className="h-6 w-6 shrink-0 text-gold" />
      )}
      <p className="min-w-0 flex-1" role="status">
        {line(tag)}
      </p>
      {tagged && (
        <button
          type="button"
          onClick={onClear}
          disabled={disabled}
          className="-mr-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ivory-soft active:bg-ivory/10"
          aria-label="Take the name off these photos"
          data-testid="guest-tag-clear"
        >
          <X className="h-6 w-6" />
        </button>
      )}
    </div>
  );
}

function line(tag: GuestTagState): React.ReactNode {
  switch (tag.status) {
    case "none":
      return "Hold up the QR code from your invitation to put your name on these";
    case "checking":
      return "Finding your name";
    case "known":
      return (
        <>
          <span className="line-clamp-1">
            These are for <span className="font-semibold">{tag.name}</span>
          </span>
          <span className="block text-base text-ivory-soft">You can put your code away now.</span>
        </>
      );
    case "unavailable":
      return (
        <>
          Got it. Your name goes on when the photos are sent.
          <span className="block text-base text-ivory-soft">You can put your code away now.</span>
        </>
      );
    case "unknown":
      return "That code isn’t a guest’s. Try the one on your own invitation.";
  }
}
