import { NextResponse } from "next/server";
import { guestCode, guestLookup, guestName } from "@booth/core";
import { errorResponse, readJson } from "@/lib/api";

/** Long enough for venue Wi-Fi, short enough that the guest is still holding the phone. */
const LOOKUP_TIMEOUT_MS = 5_000;

/**
 * What came of asking whose code this is. `unavailable` is not a no: the
 * photos still go with the code, and the gallery settles it then.
 */
export type GuestAnswer = { status: "known"; name: string } | { status: "unknown" } | { status: "unavailable" };

/**
 * A guest held a code up to the iPad. Asks the event's site whose it is,
 * so the kiosk can greet them by name before the photos are taken.
 *
 *   POST {GALLERY_GUEST_URL}
 *   Authorization: Bearer {GALLERY_SYNC_TOKEN}
 *   {"code": "<the scanned text>"}
 *
 *   200 {"name": "The Smiths"}, or 404 for a code that is nobody's.
 *
 * The kiosk asks through here because the token stays on the
 * controller. The code goes in a body, never a URL, so it is not left
 * in anybody's access log.
 */
export async function POST(request: Request) {
  try {
    const { code: scanned } = await readJson<{ code?: unknown }>(request);
    const lookup = guestLookup(process.env);
    if (lookup.kind !== "on") return NextResponse.json({ error: "Codes are not read right now" }, { status: 409 });
    const code = typeof scanned === "string" ? guestCode(scanned, lookup.host) : null;
    if (!code) return answer({ status: "unknown" });
    try {
      const res = await fetch(lookup.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${lookup.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
        cache: "no-store",
      });
      if (res.status === 404) return answer({ status: "unknown" });
      const name = res.ok ? guestName(((await res.json()) as { name?: unknown }).name) : null;
      if (name) return answer({ status: "known", name });
      console.warn(`Looking up a guest's code: ${lookup.host} answered ${res.status}`);
    } catch (err) {
      console.warn(`Looking up a guest's code: ${lookup.host} did not answer: ${err instanceof Error ? err.message : String(err)}`);
    }
    return answer({ status: "unavailable" });
  } catch (err) {
    return errorResponse(err);
  }
}

function answer(body: GuestAnswer) {
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
