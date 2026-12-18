import { NextResponse } from "next/server";
import { isShortIdShape } from "@booth/core";
import { stillHere } from "@booth/db";
import { errorResponse } from "@/lib/api";

/** A guest tapped the review or the QR screen as it warned it would move on: more time. */
export async function POST(_request: Request, ctx: RouteContext<"/api/sessions/[id]/still-here">) {
  const { id } = await ctx.params;
  if (!isShortIdShape(id)) return NextResponse.json({ error: "No such session" }, { status: 404 });
  try {
    const row = await stillHere(id);
    return NextResponse.json({ id: row.id, timeoutAt: row.timeoutAt?.toISOString() ?? null });
  } catch (err) {
    return errorResponse(err);
  }
}
