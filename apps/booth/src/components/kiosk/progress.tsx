/** Where a guest is in the visit: this screen, of the screens they will see. */
export interface Progress {
  at: number;
  of: number;
}

/**
 * Where the guests are, as a strip of film frames: filled for the screens
 * behind them, gold for this one, an outline for those to come. No words,
 * so it never competes with the heading; a screen reader hears "Step 2 of
 * 4". It counts only the screens this visit shows (a locked layout has no
 * picker, a booth with nothing to try on no get-ready screen), so the
 * count never skips one.
 */
export function FilmProgress({ progress }: { progress: Progress }) {
  return (
    <div role="img" aria-label={`Step ${progress.at} of ${progress.of}`} className="flex items-center gap-1.5" data-testid="progress" data-at={progress.at} data-of={progress.of}>
      {Array.from({ length: progress.of }, (_, i) => i + 1).map((n) => (
        <span
          key={n}
          className={`h-5 w-7 rounded-[3px] transition-colors duration-300 ${
            n < progress.at
              ? "bg-ivory/55"
              : n === progress.at
                ? "bg-gold shadow-[0_0_14px_-2px_var(--color-gold)]"
                : "ring-1 ring-ivory/30 ring-inset"
          }`}
        />
      ))}
    </div>
  );
}
