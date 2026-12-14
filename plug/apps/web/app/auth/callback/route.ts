import { NextResponse, type NextRequest } from "next/server";
import { completeMagicLink } from "@/lib/accounts";
import { ATTR_COOKIE, decodeAttribution } from "@/lib/attribution";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const base = process.env.APP_URL ?? req.nextUrl.origin;
  const res = await completeMagicLink(token, decodeAttribution(req.cookies.get(ATTR_COOKIE)?.value));
  if (!res.ok) {
    const code = /18/.test(res.error) ? "age" : /deleted/.test(res.error) ? "deleted" : "expired";
    return NextResponse.redirect(new URL(`/login?error=${code}`, base));
  }
  const dest = new URL(res.next, base);
  dest.searchParams.set("welcome", res.isNew ? "new" : "back");
  const out = NextResponse.redirect(dest);
  out.cookies.set(SESSION_COOKIE, await signSession({ userId: res.userId, email: res.email, role: res.role }), sessionCookieOptions());
  if (res.isNew) out.cookies.delete(ATTR_COOKIE);
  return out;
}
