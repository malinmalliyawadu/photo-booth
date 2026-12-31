import { NextResponse } from "next/server";
import { NO_PROPS, guestCode, guestCodes, guestName, isPoseId, parseProps, type PoseId } from "@booth/core";
import { startSession, type GuestTag } from "@booth/db";
import { errorResponse, readJson } from "@/lib/api";

/**
 * A guest tapped a layout, picked the props to pose in if the booth
 * offers any, and took the pose ideas if they wanted some. The ideas are
 * checked against the layout's shot count where the layout is known,
 * in `startSession`. A guest who held up their code sends it along with
 * the name the kiosk was given; the name is only for the booth's own
 * screens, because the gallery reads the code itself.
 */
export async function POST(request: Request) {
  try {
    const body = await readJson<{ templateId?: unknown; prop?: unknown; mix?: unknown; poses?: unknown; guest?: unknown }>(request);
    if (typeof body.templateId !== "string") {
      return NextResponse.json({ error: "templateId is required" }, { status: 400 });
    }
    const props = parseProps(body.prop ?? NO_PROPS.prop, body.mix);
    if (!props) return NextResponse.json({ error: "Unknown props" }, { status: 400 });
    let poses: PoseId[] | null = null;
    if (body.poses != null) {
      if (!Array.isArray(body.poses) || !body.poses.every(isPoseId)) {
        return NextResponse.json({ error: "Unknown pose" }, { status: 400 });
      }
      poses = body.poses;
    }
    const row = await startSession(body.templateId, props, poses, guestTag(body.guest));
    return NextResponse.json({ id: row.id, number: row.number }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * The tag to start with, or null. One that does not hold up is dropped
 * rather than refused: a name is never a reason to keep a guest from
 * their photos.
 */
function guestTag(value: unknown): GuestTag | null {
  const codes = guestCodes(process.env);
  if (codes.kind !== "on" || typeof value !== "object" || value === null) return null;
  const { code, name } = value as { code?: unknown; name?: unknown };
  const valid = typeof code === "string" ? guestCode(code, codes.host) : null;
  return valid ? { code: valid, name: guestName(name) } : null;
}
