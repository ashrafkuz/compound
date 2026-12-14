import { NextResponse, type NextRequest } from "next/server";
import { env } from "@plug/core";
import { lastMagicLink } from "@/lib/accounts";

export const dynamic = "force-dynamic";

/** Local dev and e2e only: the most recent unused magic link for an email. 404 everywhere else. */
export async function GET(req: NextRequest) {
  if (env.environment !== "local") return new NextResponse("Not found", { status: 404 });
  const email = req.nextUrl.searchParams.get("email") ?? "";
  const link = await lastMagicLink(email);
  if (!link) return NextResponse.json({ error: "no link" }, { status: 404 });
  return NextResponse.json({ link });
}
