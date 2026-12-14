import { NextResponse, type NextRequest } from "next/server";
import { ATTR_COOKIE, cleanCode, encodeAttribution } from "@/lib/attribution";

/** Friend referral link. Stores the code (first touch wins over nothing, but a friend link beats bare UTMs). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = cleanCode(raw);
  const base = process.env.APP_URL ?? req.nextUrl.origin;
  const res = NextResponse.redirect(new URL("/?ref=" + (code ?? ""), base));
  if (code) {
    res.cookies.set(ATTR_COOKIE, encodeAttribution({ utm: { utm_source: "referral" }, code, source: "friend", landing: `/r/${code}`, at: new Date().toISOString() }), {
      httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 86_400, secure: base.startsWith("https://"),
    });
  }
  return res;
}
