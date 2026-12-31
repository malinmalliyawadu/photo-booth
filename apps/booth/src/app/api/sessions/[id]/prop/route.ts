import { NextResponse } from "next/server";
import { isShortIdShape, parseProps } from "@booth/core";
import { chooseProps } from "@booth/db";
import { errorResponse, readJson } from "@/lib/api";

/** The guest picked other props on the review screen, or dealt the mix again. */
export async function POST(request: Request, ctx: RouteContext<"/api/sessions/[id]/prop">) {
  const { id } = await ctx.params;
  if (!isShortIdShape(id)) return NextResponse.json({ error: "No such session" }, { status: 404 });
  try {
    const body = await readJson<{ prop?: unknown; mix?: unknown }>(request);
    const props = parseProps(body.prop, body.mix);
    if (!props) return NextResponse.json({ error: "Unknown props" }, { status: 400 });
    const row = await chooseProps(id, props);
    return NextResponse.json({ id: row.id, prop: row.prop, mix: row.mix });
  } catch (err) {
    return errorResponse(err);
  }
}
