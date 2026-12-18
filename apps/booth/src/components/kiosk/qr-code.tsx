"use client";

import { useMemo } from "react";
import QRCode from "qrcode";

/**
 * A QR code drawn in the page, from the link itself: there is no image
 * to fetch, so the gift tag never shows blank while one loads, and the
 * link is known the moment the session is. One path of dark modules on
 * the tag's ivory, with a one-module quiet zone, the tag's own margin
 * doing the rest.
 */
export function QrCode({ text, label, className, testId }: { text: string; label: string; className?: string; testId?: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
    let d = "";
    for (let row = 0; row < modules.size; row++) {
      for (let col = 0; col < modules.size; col++) {
        if (modules.get(row, col)) d += `M${col + 1} ${row + 1}h1v1h-1z`;
      }
    }
    return { size: modules.size + 2, path: d };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className={className} shapeRendering="crispEdges" data-testid={testId} data-link={text}>
      <path d={path} fill="var(--color-velvet)" />
    </svg>
  );
}
