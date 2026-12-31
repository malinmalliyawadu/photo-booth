import { describe, expect, it } from "vitest";
import { GUEST_NAME_MAX_LENGTH, guestCode, guestCodes, guestLookup, guestName } from "./guests";

const URL_ = "https://w.example/api/booth/guests";

describe("guestLookup", () => {
  it("is off without a URL, whatever the sync has", () => {
    expect(guestLookup({})).toEqual({ kind: "off" });
    expect(guestLookup({ GALLERY_GUEST_URL: " ", GALLERY_SYNC_TOKEN: "t" })).toEqual({ kind: "off" });
  });

  it("is on with a URL and the sync's token", () => {
    expect(guestLookup({ GALLERY_GUEST_URL: ` ${URL_} `, GALLERY_SYNC_TOKEN: "t" })).toEqual({ kind: "on", url: URL_, token: "t", host: "w.example" });
  });

  it("reports what it cannot use", () => {
    expect(guestLookup({ GALLERY_GUEST_URL: URL_ })).toMatchObject({ kind: "invalid", detail: expect.stringContaining("GALLERY_SYNC_TOKEN") });
    expect(guestLookup({ GALLERY_GUEST_URL: "w.example/x", GALLERY_SYNC_TOKEN: "t" })).toMatchObject({ kind: "invalid", detail: expect.stringContaining("not a URL") });
    expect(guestLookup({ GALLERY_GUEST_URL: "ftp://w.example/x", GALLERY_SYNC_TOKEN: "t" })).toMatchObject({ kind: "invalid", detail: expect.stringContaining("http") });
  });
});

describe("guestCodes", () => {
  it("tells the screens the site and never the token", () => {
    expect(guestCodes({ GALLERY_GUEST_URL: URL_, GALLERY_SYNC_TOKEN: "s3cret" })).toEqual({ kind: "on", host: "w.example" });
    expect(guestCodes({})).toEqual({ kind: "off" });
    expect(guestCodes({ GALLERY_GUEST_URL: URL_ })).toMatchObject({ kind: "invalid" });
  });
});

describe("guestCode", () => {
  const link = "https://w.example/i/abcdefghjkmnpqrstuvw";

  it("takes a link to the event's site, whitespace and all", () => {
    expect(guestCode(link, "w.example")).toBe(link);
    expect(guestCode(` ${link}/photos\n`, "w.example")).toBe(`${link}/photos`);
    expect(guestCode("http://localhost:3000/i/x", "localhost:3000")).toBe("http://localhost:3000/i/x");
  });

  it("ignores every other code a guest might hold up", () => {
    for (const text of ["", "WIFI:S:home;P:hunter2;;", "https://elsewhere.example/i/x", "https://w.example.evil.example/i/x", "https://w.example@evil.example/", "ftp://w.example/i/x", "http://localhost:3001/i/x"]) {
      expect(guestCode(text, "w.example")).toBeNull();
    }
    expect(guestCode(`${link}?${"x".repeat(600)}`, "w.example")).toBeNull();
  });
});

describe("guestName", () => {
  it("keeps a name to one line", () => {
    expect(guestName("  The \n Whitfields ")).toBe("The Whitfields");
  });

  it("is null for anything that is not a name", () => {
    for (const value of [undefined, null, 7, "", "  "]) expect(guestName(value)).toBeNull();
  });

  it("cuts an endless one short", () => {
    const name = guestName("é".repeat(200))!;
    expect([...name]).toHaveLength(GUEST_NAME_MAX_LENGTH);
    expect(name.endsWith("…")).toBe(true);
  });
});
