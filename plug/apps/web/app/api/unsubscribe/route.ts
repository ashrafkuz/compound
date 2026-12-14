import { eq } from "drizzle-orm";
import { getDb } from "@plug/db";
import { consents, preferences } from "@plug/db/schema";
import { verifyUserToken } from "@/lib/auth";

/** RFC 8058 one-click unsubscribe (List-Unsubscribe-Post). POST /api/unsubscribe?t=<signed token> */
export async function POST(req: Request) {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  const userId = verifyUserToken("unsub", t);
  if (!userId) return new Response("Not found", { status: 404 });
  const db = getDb();
  await db.update(preferences).set({ digestChannel: "none", smsOptInAt: null, updatedAt: new Date().toISOString() }).where(eq(preferences.userId, userId));
  await db.insert(consents).values({ userId, kind: "email", value: "unsubscribed", version: "2026-12-14", text: "One-click unsubscribe." });
  return new Response("Unsubscribed", { status: 200 });
}
