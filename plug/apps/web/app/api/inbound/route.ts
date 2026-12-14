import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { JOBS, env, log, safeEqual } from "@plug/core";
import { getDb, getStorage } from "@plug/db";
import { inboundEmails, users } from "@plug/db/schema";
import { enqueue } from "@/lib/queue";
import { parseInbound } from "@/lib/inbound";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.INBOUND_WEBHOOK_SECRET;
  if (!secret) return env.environment === "local";
  const url = new URL(req.url);
  const given = req.headers.get("x-plug-inbound-secret") ?? req.headers.get("x-webhook-secret") ?? url.searchParams.get("token") ?? "";
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  return (given && safeEqual(given, secret)) || (bearer !== "" && safeEqual(bearer, secret));
}

export async function POST(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  const raw = await req.text();
  if (raw.length > 5_000_000) return new Response("Too large", { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const msg = parseInbound(body);
  const domain = env.inboundDomain.toLowerCase();
  const handle = msg.to.map((t) => t.split("@")).find(([, d]) => d === domain)?.[0]?.split("+")[0];
  if (!handle) return Response.json({ ok: true, placed: false, reason: "no matching alias" });
  const db = getDb();
  const [u] = await db.select({ id: users.id, deletedAt: users.deletedAt }).from(users).where(eq(users.handle, handle));
  if (!u || u.deletedAt) return Response.json({ ok: true, placed: false, reason: "unknown alias" });

  const id = randomUUID();
  const rawPath = `${u.id}/${id}.json`;
  await getStorage().put("inbound", rawPath, Buffer.from(raw), "application/json");
  await db.insert(inboundEmails).values({ id, userId: u.id, fromAddr: msg.from?.slice(0, 300), subject: msg.subject?.slice(0, 500), rawPath, bodyText: msg.text?.slice(0, 50_000) ?? null });
  const q = await enqueue(JOBS.inboundEmail, { inboundEmailId: id });
  if (!q.ok) log.warn("inbound email stored but not enqueued");
  return Response.json({ ok: true, id });
}
