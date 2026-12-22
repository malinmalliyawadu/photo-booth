"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { guestCode } from "@booth/core";
import type { GuestAnswer } from "@/app/api/kiosk/guest/route";
import { post } from "@/components/use-snapshot";
import type { ReadReply, ReadRequest } from "./code-reader.worker";

/**
 * The frame is read at this size. A phone held out at arm's length is a
 * small part of an ultra-wide frame, and a code needs a few pixels for
 * each of its squares, so this is well above what the faces need.
 */
const READ_LONG_EDGE = 1600;
/** Between one read and the next: quick to notice a code, light on the iPad. */
const READ_EVERY_MS = 250;

/** The code a guest held up, and what is known about it so far. */
export type GuestTagState =
  | { status: "none" }
  | { status: "checking"; code: string }
  | { status: "known"; code: string; name: string }
  /** The site did not answer: the code goes with the photos, and is settled there. */
  | { status: "unavailable"; code: string }
  /** From the event's site, but nobody's. */
  | { status: "unknown"; code: string };

/** What a session starts with: the code and the name, unless the code is nobody's. */
export function tagOf(state: GuestTagState): { code: string; name: string | null } | null {
  if (state.status === "none" || state.status === "unknown") return null;
  return { code: state.code, name: state.status === "known" ? state.name : null };
}

/**
 * Watches the camera for a guest's code while `host` is set (the event's
 * site, which is the only one whose codes count) and asks whose it is.
 * The last code held up wins. A guest who takes their name off is not
 * tagged again by the card still in their hand, only by another code or
 * by the same one once it has left the frame.
 */
export function useGuestTag(video: RefObject<HTMLVideoElement | null>, host: string | null): { tag: GuestTagState; clear: () => void } {
  const [tag, setTag] = useState<GuestTagState>({ status: "none" });
  /** The code last acted on, so one held still is asked about once. */
  const handled = useRef<string | null>(null);
  /** Taken off by the guest: ignored until a frame comes without it. */
  const dropped = useRef(false);

  const found = useCallback((code: string | null) => {
    if (code === null) {
      if (dropped.current) {
        dropped.current = false;
        handled.current = null;
      }
      return;
    }
    if (code === handled.current) return;
    handled.current = code;
    dropped.current = false;
    setTag({ status: "checking", code });
    const settle = (next: GuestTagState) => setTag((now) => (now.status === "checking" && now.code === code ? next : now));
    post("/api/kiosk/guest", { code })
      .then(async (res) => {
        const answer: GuestAnswer = res.ok ? ((await res.json()) as GuestAnswer) : { status: "unavailable" };
        settle({ ...answer, code });
      })
      .catch(() => settle({ status: "unavailable", code }));
  }, []);

  const clear = useCallback(() => {
    dropped.current = true;
    setTag({ status: "none" });
  }, []);

  useEffect(() => {
    if (host === null) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const reader = new Worker(new URL("./code-reader.worker.ts", import.meta.url), { type: "module" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const again = () => {
      if (!stopped) timer = setTimeout(read, READ_EVERY_MS);
    };
    // One frame at a time: the next is read once this one is answered.
    const read = () => {
      const v = video.current;
      if (!v || v.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || v.videoWidth === 0) return again();
      const scale = Math.min(1, READ_LONG_EDGE / Math.max(v.videoWidth, v.videoHeight));
      const width = Math.round(v.videoWidth * scale);
      const height = Math.round(v.videoHeight * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.drawImage(v, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height).data.buffer;
      reader.postMessage({ pixels, width, height } satisfies ReadRequest, [pixels]);
    };
    reader.onmessage = (event: MessageEvent<ReadReply>) => {
      if ("error" in event.data) console.warn("Reading codes from the camera failed", event.data.error);
      else found(event.data.texts.map((text) => guestCode(text, host)).find((code) => code !== null) ?? null);
      again();
    };
    // The worker itself would not load: the kiosk goes on without codes.
    reader.onerror = (event) => {
      console.warn("The code reader would not load; photos go untagged", event.message);
      stopped = true;
    };
    read();
    return () => {
      stopped = true;
      clearTimeout(timer);
      reader.terminate();
    };
  }, [host, video, found]);

  return { tag, clear };
}
