/**
 * Whose photos these are: a guest holds the QR code from their
 * invitation up to the iPad while they get ready, and the session goes
 * to the gallery under their name.
 *
 * The booth keeps no guest list. The code is a link to the event's own
 * site (for the wedding, the invitation link, which is also how a
 * household asks for songs), and only that site knows who it belongs
 * to. So the booth reads the code, asks for the name to show, and sends
 * the code along with the photos; the gallery settles whose it is.
 *
 * A code like that is usually the guest's credential on the site, not
 * just a label. It is never drawn, logged or put in the snapshot, which
 * any screen on the booth's Wi-Fi can read; only the name is.
 */

/** Longer than any invitation link; a code past it is something else. */
const CODE_MAX_LENGTH = 512;
/** A name longer than this would not fit on any screen that shows it. */
export const GUEST_NAME_MAX_LENGTH = 80;

export type GuestLookup =
  /** Not configured: the kiosk does not look for codes. */
  | { kind: "off" }
  | { kind: "invalid"; detail: string }
  | { kind: "on"; url: string; token: string; host: string };

/**
 * Where a scanned code is looked up: `GALLERY_GUEST_URL`, asked with the
 * same token the photos are sent with. Without that token it could only
 * be refused, so half a configuration is reported, as for the sync.
 */
export function guestLookup(env: Record<string, string | undefined>): GuestLookup {
  // `|| ""`: a compose file passes an unset variable as "".
  const url = (env.GALLERY_GUEST_URL || "").trim();
  const token = (env.GALLERY_SYNC_TOKEN || "").trim();
  if (!url) return { kind: "off" };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { kind: "invalid", detail: `GALLERY_GUEST_URL is not a URL: ${url}` };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { kind: "invalid", detail: `GALLERY_GUEST_URL must be http(s): ${url}` };
  }
  if (!token) return { kind: "invalid", detail: "GALLERY_GUEST_URL is set but GALLERY_SYNC_TOKEN is not" };
  return { kind: "on", url, token, host: parsed.host };
}

/** What the screens are told: whether codes are read, and from which site. Never the token. */
export type GuestCodes = { kind: "off" } | { kind: "invalid"; detail: string } | { kind: "on"; host: string };

export function guestCodes(env: Record<string, string | undefined>): GuestCodes {
  const lookup = guestLookup(env);
  return lookup.kind === "on" ? { kind: "on", host: lookup.host } : lookup;
}

/**
 * The scanned text if it could be a guest's code, else null. Only links
 * to the event's own site count, so whatever else is held up to the
 * camera (a ticket, a Wi-Fi password, the booth's own print) is neither
 * remarked on nor sent anywhere.
 */
export function guestCode(text: string, host: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > CODE_MAX_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  return parsed.host === host ? trimmed : null;
}

/** A name fit to show: one line, not empty, not endless. Null for anything else. */
export function guestName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) return null;
  const letters = [...name];
  return letters.length <= GUEST_NAME_MAX_LENGTH ? name : `${letters.slice(0, GUEST_NAME_MAX_LENGTH - 1).join("").trimEnd()}…`;
}
