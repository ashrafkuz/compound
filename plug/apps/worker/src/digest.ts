import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { cycleFor, env, hardFilter, log, type Program } from "@plug/core";
import { loadPrograms, loadStudentContext, schema as s, type Db } from "@plug/db";
import { renderDigest, type DigestData, type DigestItem } from "@plug/email";
import { forecastWindow, opensInWords } from "@plug/sources";
import { entitlements } from "./checks";
import type { WorkerDeps } from "./deps";

export interface DigestUser { timezone: string; digestTime?: string | null; frequency: "daily" | "weekly"; lastForDate?: string | null }

function localParts(now: Date, tz: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(now);
  } catch {
    return localParts(now, "America/Los_Angeles");
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hhmm: `${get("hour")}:${get("minute")}`, weekday: get("weekday") };
}

/**
 * Is this student's digest due? At or after their digest time (default 07:30) in their time zone, once per
 * local day; free plans get it weekly on Mondays.
 */
export function digestDue(user: DigestUser, now: Date): { due: boolean; forDate: string } {
  const { date, hhmm, weekday } = localParts(now, user.timezone || "America/Los_Angeles");
  const at = /^\d{1,2}:\d{2}$/.test(user.digestTime ?? "") ? user.digestTime!.padStart(5, "0") : "07:30";
  const due = hhmm >= at && user.lastForDate !== date && (user.frequency === "daily" || weekday === "Mon");
  return { due, forDate: date };
}

const DAY = 86_400_000;
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export async function buildDigestData(db: Db, userId: string, since: Date, now: Date, frequency: "daily" | "weekly"): Promise<DigestData> {
  const ctx = (await loadStudentContext(db, userId))!;
  const app = env.appUrl;
  const firstName = ctx.profile.preferredName || ctx.profile.firstName || "there";

  const apps = await db.select({ a: s.applications, p: s.programs, firm: s.firms.name, fit: s.matches.fit, reason: s.matches.reason, priority: s.matches.priority })
    .from(s.applications).innerJoin(s.programs, eq(s.programs.id, s.applications.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
    .leftJoin(s.matches, and(eq(s.matches.userId, s.applications.userId), eq(s.matches.programId, s.applications.programId)))
    .where(eq(s.applications.userId, userId));
  const item = (r: (typeof apps)[number], detail: string | null): DigestItem => ({
    firm: r.firm, title: r.p.title, officialUrl: r.p.applyUrl, cardUrl: `${app}/tracker/${r.a.id}`, detail, foundFirst: r.p.foundFirst,
  });

  const queued = apps.filter((r) => r.a.status === "queued").sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const needsYou = apps.filter((r) => r.a.status === "needs_you");
  const submitted = apps.filter((r) => r.a.submittedAt && new Date(r.a.submittedAt) > since && new Date(r.a.submittedAt) <= now);

  const matches = await db.select({ m: s.matches, p: s.programs, firm: s.firms.name }).from(s.matches)
    .innerJoin(s.programs, eq(s.programs.id, s.matches.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
    .where(and(eq(s.matches.userId, userId), eq(s.matches.hidden, false)));
  const programItem = (r: (typeof matches)[number], detail: string): DigestItem => ({
    firm: r.firm, title: r.p.title, officialUrl: r.p.applyUrl, cardUrl: `${app}/programs/${r.p.id}`, detail, foundFirst: r.p.foundFirst,
  });
  const newMatches = matches.filter((r) => new Date(r.m.createdAt) > since).sort((a, b) => b.m.priority - a.m.priority).slice(0, 8)
    .map((r) => programItem(r, `Fit ${r.m.fit}. ${r.m.reason}`));

  const submittedProgramIds = new Set(apps.filter((r) => r.a.submittedAt).map((r) => r.p.id));
  const in7 = now.getTime() + 7 * DAY;
  const closingSoon = matches
    .filter((r) => r.p.status === "live" && r.p.closesAt && new Date(r.p.closesAt).getTime() > now.getTime() && new Date(r.p.closesAt).getTime() <= in7 && !submittedProgramIds.has(r.p.id))
    .sort((a, b) => new Date(a.p.closesAt!).getTime() - new Date(b.p.closesAt!).getTime()).slice(0, 6)
    .map((r) => programItem(r, `Closes ${fmtDay(r.p.closesAt!)}`));

  // Opens soon: announced open dates on matched programs, plus forecasts from past cycles of closed programs.
  const in30 = now.getTime() + 30 * DAY;
  const opensSoon: DigestItem[] = matches
    .filter((r) => r.p.opensAt && new Date(r.p.opensAt).getTime() > now.getTime() && new Date(r.p.opensAt).getTime() <= in30)
    .map((r) => programItem(r, `Opens ${fmtDay(r.p.opensAt!)}`));
  const closed = await loadPrograms(db, eq(s.programs.status, "closed"));
  if (closed.length) {
    const keys = await db.select({ id: s.programs.id, key: s.programs.programKey }).from(s.programs).where(inArray(s.programs.id, closed.map((p) => p.id)));
    const keyOf = new Map(keys.map((k) => [k.id, k.key]));
    const cycles = await db.select().from(s.programCycles).where(inArray(s.programCycles.programKey, [...new Set(keys.map((k) => k.key))]));
    const nextCycle = cycleFor(now);
    for (const p of closed) {
      if (opensSoon.length >= 6) break;
      const own = cycles.filter((c) => c.programKey === keyOf.get(p.id));
      const f = forecastWindow(own.map((c) => ({ cycle: c.cycle, openedAt: c.openedAt, closedAt: c.closedAt })), String(Number(nextCycle) + (own.some((c) => c.cycle === nextCycle) ? 1 : 0)));
      if (!f?.opensAt) continue;
      const t = new Date(f.opensAt).getTime();
      if (t <= now.getTime() || t > in30) continue;
      const asOpen: Program = { ...p, status: "live", closesAt: null, opensAt: f.opensAt };
      if (!hardFilter(ctx, asOpen, { now }).eligible) continue;
      opensSoon.push({ firm: p.firmName, title: p.title, officialUrl: p.applyUrl, cardUrl: `${app}/programs/${p.id}`, detail: `${opensInWords(f.opensAt, now)} (${f.basis})` });
    }
  }

  const statusEvents = await db.select({ e: s.applicationEvents, p: s.programs, firm: s.firms.name }).from(s.applicationEvents)
    .innerJoin(s.applications, eq(s.applications.id, s.applicationEvents.applicationId)).innerJoin(s.programs, eq(s.programs.id, s.applications.programId))
    .innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
    .where(and(eq(s.applications.userId, userId), eq(s.applicationEvents.kind, "status"), gt(s.applicationEvents.createdAt, since.toISOString()), lt(s.applicationEvents.createdAt, now.toISOString())));
  const statusChanges = statusEvents.map((r) => ({ firm: r.firm, title: r.p.title, officialUrl: r.p.applyUrl, cardUrl: `${app}/tracker`, detail: String(r.e.payload?.label ?? r.e.payload?.to ?? "Update") }));

  return {
    firstName, forDate: "", frequency,
    needsReview: { count: queued.length, top: queued.slice(0, 3).map((r) => item(r, r.reason ?? (r.a.queueReasons[0] ?? null))) },
    needsYou: needsYou.slice(0, 5).map((r) => item(r, r.a.needsYouReason)),
    submitted: submitted.map((r) => item(r, r.a.confirmation ? "Confirmation saved to your tracker." : "Sent. Watching for the confirmation email.")),
    newMatches, opensSoon, closingSoon, statusChanges,
  };
}

/** Render and send one student's digest for a local date. A digests row is claimed first, so it never sends twice. */
export async function sendDigest(userId: string, forDate: string, deps: Pick<WorkerDeps, "db" | "sendEmail" | "sendSms" | "now">): Promise<{ sent: boolean; reason?: string; subject?: string }> {
  const { db } = deps;
  const now = deps.now();
  const [user] = await db.select().from(s.users).where(eq(s.users.id, userId));
  if (!user || user.deletedAt) return { sent: false, reason: "no_user" };
  const [pref] = await db.select().from(s.preferences).where(eq(s.preferences.userId, userId));
  if (pref?.digestChannel === "none") return { sent: false, reason: "unsubscribed" };
  const { plan } = await entitlements(db, userId, now);
  const frequency = plan.features.digest;

  const [prev] = await db.select().from(s.digests).where(and(eq(s.digests.userId, userId), eq(s.digests.channel, "email"), lt(s.digests.forDate, forDate))).orderBy(desc(s.digests.forDate)).limit(1);
  const [claim] = await db.insert(s.digests).values({ userId, forDate, channel: "email", sentAt: now.toISOString(), payload: { status: "sending" } })
    .onConflictDoNothing().returning({ id: s.digests.id });
  if (!claim) return { sent: false, reason: "already_sent" };

  try {
    const since = prev ? new Date(prev.sentAt) : new Date(now.getTime() - (frequency === "weekly" ? 7 : 1) * DAY);
    const data = await buildDigestData(db, userId, since, now, frequency);
    data.forDate = forDate;
    const email = await renderDigest(data);
    await deps.sendEmail({ to: user.email, subject: email.subject, html: email.html, text: email.text, tags: { kind: "digest" } } as any);
    await db.update(s.digests).set({ payload: { subject: email.subject, counts: { needsReview: data.needsReview.count, needsYou: data.needsYou.length, submitted: data.submitted.length, newMatches: data.newMatches.length, opensSoon: data.opensSoon.length, closingSoon: data.closingSoon.length, statusChanges: data.statusChanges.length } } }).where(eq(s.digests.id, claim.id));

    // SMS one-liner: opt-in only, and only on plans that include it.
    if (pref?.digestChannel === "email_sms" && pref.smsOptInAt && plan.features.sms) {
      const ctx = await loadStudentContext(db, userId);
      const phone = ctx?.profile.phone;
      const [smsClaim] = phone ? await db.insert(s.digests).values({ userId, forDate, channel: "sms", sentAt: now.toISOString(), payload: {} }).onConflictDoNothing().returning({ id: s.digests.id }) : [];
      if (phone && smsClaim) {
        try { await deps.sendSms(phone, `Plug: ${email.subject}. ${env.appUrl}/queue`, { optedIn: true }); }
        catch (e) { log.warn("digest sms failed", { userId, error: (e as Error).message }); }
      }
    }
    return { sent: true, subject: email.subject };
  } catch (e) {
    await db.delete(s.digests).where(eq(s.digests.id, claim.id));
    throw e;
  }
}

/** Every 15 minutes: send digests that are due. Returns who got one. */
export async function runDigestSchedule(deps: Pick<WorkerDeps, "db" | "sendEmail" | "sendSms" | "now">, enqueue?: (p: { userId: string; forDate: string }) => Promise<void>) {
  const now = deps.now();
  const rows = (await deps.db.execute(sql`
    select u.id, coalesce(sp.timezone, 'America/Los_Angeles') as timezone, p.digest_time,
      (select max(for_date)::text from digests d where d.user_id = u.id and d.channel = 'email') as last_for_date,
      exists (select 1 from passes ps where ps.user_id = u.id and ps.starts_at <= ${now.toISOString()} and ps.ends_at > ${now.toISOString()} and ps.refunded_at is null) as paid
    from users u join preferences p on p.user_id = u.id left join student_profiles sp on sp.user_id = u.id
    where u.deleted_at is null`)) as unknown as Array<{ id: string; timezone: string; digest_time: string | null; last_for_date: string | null; paid: boolean }>;
  const sent: string[] = [];
  for (const r of rows) {
    const { due, forDate } = digestDue({ timezone: r.timezone, digestTime: r.digest_time, frequency: r.paid ? "daily" : "weekly", lastForDate: r.last_for_date }, now);
    if (!due) continue;
    try {
      if (enqueue) await enqueue({ userId: r.id, forDate });
      else if ((await sendDigest(r.id, forDate, deps)).sent) sent.push(r.id);
    } catch (e) {
      log.error("digest failed", { userId: r.id, error: (e as Error).message });
    }
  }
  return sent;
}
