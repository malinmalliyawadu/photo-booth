import { NextResponse } from "next/server";
import { isShortIdShape } from "@booth/core";
import { retake } from "@booth/db";
import { errorResponse } from "@/lib/api";

/**
 * The guest wants another go: every photo, or with `{ "shot": n }` just
 * that one (a blink in photo 2). An empty body is every photo.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/sessions/[id]/retake">) {
  const { id } = await ctx.params;
  if (!isShortIdShape(id)) return NextResponse.json({ error: "No such session" }, { status: 404 });
  try {
    const text = await request.text();
    let shot: unknown;
    if (text.trim()) {
      try {
        shot = (JSON.parse(text) as { shot?: unknown }).shot;
      } catch {
        return NextResponse.json({ error: "Malformed JSON" }, { status: 400 });
      }
    }
    if (shot !== undefined && !Number.isInteger(shot)) return NextResponse.json({ error: "Which photo?" }, { status: 400 });
    const row = await retake(id, shot as number | undefined);
    return NextResponse.json({ id: row.id, phase: row.phase, shot: row.shot });
  } catch (err) {
    return errorResponse(err);
  }
}
