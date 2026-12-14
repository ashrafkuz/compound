import { cookies, headers } from "next/headers";
import { ATTR_COOKIE, decodeAttribution } from "./attribution";

export async function clientIp(): Promise<string> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (fwd || h.get("x-real-ip") || "local").slice(0, 64);
}

export async function cookieAttribution() {
  const jar = await cookies();
  return decodeAttribution(jar.get(ATTR_COOKIE)?.value);
}
