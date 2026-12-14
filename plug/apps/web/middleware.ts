import { NextResponse, type NextRequest } from "next/server";
import { ATTR_COOKIE, attributionFromUrl, cleanCode, encodeAttribution } from "./lib/attribution";

/**
 * First-touch attribution: UTMs and creator/referral codes from any landing URL are kept in a cookie
 * for 30 days and written to `referrals` at sign-up. /ig/<creator> pages carry the creator code.
 */
export function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const res = NextResponse.next();
  if (req.method !== "GET" || req.cookies.get(ATTR_COOKIE)) return res;

  const ig = url.pathname.match(/^\/ig(?:\/([^/]+))?\/?$/);
  const creator = ig ? cleanCode(ig[1] ?? "plug-ig") : undefined;
  const attr = attributionFromUrl(url, creator ? { code: creator, source: "creator" } : {});
  if (attr) {
    if (ig && !attr.utm.utm_source) attr.utm.utm_source = "instagram";
    res.cookies.set(ATTR_COOKIE, encodeAttribution(attr), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 86_400, secure: url.protocol === "https:" });
  }
  return res;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|icons|icon|apple-icon|manifest.webmanifest|favicon.ico).*)"],
};
