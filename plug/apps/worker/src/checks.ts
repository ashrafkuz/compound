import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { cycleFor, LIMITS, PLANS, planFor, type AtsType, type Blocker, type Plan } from "@plug/core";
import { activePass, killSwitchOn, schema as s, type Db, type Tx } from "@plug/db";
import { SUBMITTED_STATUSES } from "./fit";

type Conn = Db | Tx;

/** Plain-words reasons for the "Needs you" card (docs/05 voice). */
export function needsYouReason(b: Blocker, portal: string): string {
  switch (b.kind) {
    case "account_wall": return `${portal} needs you to make an account here. Tap to finish; every answer is filled in.`;
    case "login": return `${portal} needs you to log in. Tap to finish; your answers are ready.`;
    case "captcha": return "This one has a CAPTCHA, so you'll finish it. Your answers are ready.";
    case "assessment": return "There's an assessment in this application. Only you can take it.";
    case "video_interview": return "It asks for a recorded video. That part is yours.";
    case "unknown_form": return "Plug couldn't read this form well enough to fill it. Tap to open it; your answers are ready.";
  }
}

export const AI_USAGE_REASON = "It asks whether you used AI. Only you can answer that.";
export const UNSUPPORTED_PORTAL_REASON = "Plug can't fill this portal yet. Tap to open it; the browser extension can help.";

export function portalName(ats: string): string {
  const names: Record<string, string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workday: "Workday", smartrecruiters: "SmartRecruiters", icims: "iCIMS", taleo: "Taleo", successfactors: "SuccessFactors" };
  return names[ats] ?? "This portal";
}

/** Plan entitlements: free is Co-pilot at most with 5 drafts per season. */
export async function entitlements(db: Conn, userId: string, now: Date): Promise<{ plan: Plan; seasonStart: Date; pass: Awaited<ReturnType<typeof activePass>> }> {
  const pass = await activePass(db as Db, userId, now);
  const plan = pass ? planFor(pass.planCode) : PLANS.free;
  const m = now.getUTCMonth();
  const seasonStart = pass ? new Date(pass.startsAt) : new Date(Date.UTC(now.getUTCFullYear(), m < 4 ? 0 : m < 8 ? 4 : 8, 1));
  return { plan, seasonStart, pass };
}

export function effectiveLevel(requested: number, plan: Plan): 0 | 1 | 2 | 3 {
  const allowed = plan.features.autopilotLevels.filter((l) => l <= requested);
  return (allowed.length ? Math.max(...allowed) : 0) as 0 | 1 | 2 | 3;
}

export interface SubmissionFacts {
  firmCap: number | null;
  alreadyAppliedToRequisition: boolean;
  appsToFirmThisCycle: number;
  maxRolesPerFirmPerCycle: number;
  submissionsThisWeek: number;
  firmSeenBefore: boolean;
  consentForLevel: boolean;
  autoSubmitAllowedForUser: boolean;
  quiet: boolean;
  killSwitchOn: boolean;
  killScope?: string;
  workAuthConfirmed: boolean;
}

/** Everything decideSubmission needs from the database, read fresh. */
export async function submissionFacts(conn: Conn, a: {
  userId: string; applicationId: string; firmId: string; requisitionKey: string; cycle: string | null; ats: AtsType | string; level: number; now: Date;
}): Promise<SubmissionFacts> {
  const cycle = a.cycle ?? cycleFor(a.now);
  const [rule] = await conn.select().from(s.firmRules).where(and(eq(s.firmRules.firmId, a.firmId), eq(s.firmRules.cycle, cycle)));
  const dup = await conn.select({ id: s.applications.id }).from(s.applications).where(and(
    eq(s.applications.userId, a.userId), eq(s.applications.requisitionKey, a.requisitionKey), ne(s.applications.id, a.applicationId),
    inArray(s.applications.status, [...SUBMITTED_STATUSES]),
  ));
  const firmApps = (await conn.execute(sql`select count(*)::int as n from applications a join programs p on p.id = a.program_id
    where a.user_id = ${a.userId} and p.firm_id = ${a.firmId} and coalesce(a.cycle, ${cycle}) = ${cycle} and a.id <> ${a.applicationId}
    and a.status in ('submitting','submitted','assessment','interview','offer','rejected')`)) as unknown as Array<{ n: number }>;
  const week = (await conn.execute(sql`select count(*)::int as n from applications where user_id = ${a.userId} and submitted_at >= ${new Date(a.now.getTime() - 7 * 86_400_000).toISOString()}`)) as unknown as Array<{ n: number }>;
  const seen = (await conn.execute(sql`select 1 from applications a join programs p on p.id = a.program_id
    where a.user_id = ${a.userId} and p.firm_id = ${a.firmId} and a.approved_by = 'student' and a.status in ('submitting','submitted','assessment','interview','offer','rejected') limit 1`)) as unknown as unknown[];
  const [consent] = await conn.select().from(s.consents).where(and(eq(s.consents.userId, a.userId), eq(s.consents.kind, "autopilot_level"))).orderBy(desc(s.consents.createdAt)).limit(1);
  const [user] = await conn.select().from(s.users).where(eq(s.users.id, a.userId));
  const [pref] = await conn.select({ quietUntil: s.preferences.quietUntil }).from(s.preferences).where(eq(s.preferences.userId, a.userId));
  const [wa] = await conn.select({ confirmedAt: s.workAuthorization.confirmedAt }).from(s.workAuthorization).where(eq(s.workAuthorization.userId, a.userId));
  const ks = await killSwitchOn(conn as Db, { ats: a.ats, firmId: a.firmId, userId: a.userId });
  const today = a.now.toISOString().slice(0, 10);
  return {
    firmCap: rule?.maxAppsPerCandidate ?? null,
    alreadyAppliedToRequisition: dup.length > 0,
    appsToFirmThisCycle: firmApps[0]?.n ?? 0,
    maxRolesPerFirmPerCycle: rule?.maxRolesPerCycle ?? LIMITS.perStudent.defaultMaxRolesPerFirmPerCycle,
    submissionsThisWeek: week[0]?.n ?? 0,
    firmSeenBefore: seen.length > 0,
    consentForLevel: !!consent && Number(consent.value) >= a.level,
    autoSubmitAllowedForUser: !!user?.autoSubmitEnabled && !user.paused,
    quiet: !!pref?.quietUntil && pref.quietUntil >= today,
    killSwitchOn: ks.on,
    killScope: ks.scope,
    workAuthConfirmed: !!wa?.confirmedAt,
  };
}

export async function addEvent(conn: Conn, applicationId: string, kind: string, payload: Record<string, unknown> = {}, screenshotPath: string | null = null) {
  await conn.insert(s.applicationEvents).values({ applicationId, kind, payload, screenshotPath });
}

