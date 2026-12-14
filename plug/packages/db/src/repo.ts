import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  decryptJson, encryptJson, type EligibilityPrivate, type Preferences, type Program, type StudentContext,
  type VoiceInterview, type WorkAuthorization, env,
} from "@plug/core";
import { getDb, type Db, type Tx } from "./client";
import * as s from "./schema";

type Conn = Db | Tx;

export function toProgram(row: typeof s.programs.$inferSelect, firmName: string): Program {
  return {
    id: row.id, firmId: row.firmId, firmName, title: row.title, programType: row.programType as Program["programType"],
    track: (row.track as Program["track"]) ?? null, locations: row.locations, classYears: row.classYears, gradWindow: row.gradWindow ?? null,
    eligibilityGroups: row.eligibilityGroups as Program["eligibilityGroups"], workAuthRule: row.workAuthRule as Program["workAuthRule"],
    opensAt: row.opensAt, closesAt: row.closesAt, rolling: row.rolling, applyUrl: row.applyUrl, atsType: row.atsType as Program["atsType"],
    requisitionId: row.requisitionId, comp: row.comp, description: row.description, foundFirst: row.foundFirst, status: row.status,
    confidence: Number(row.confidence),
  };
}

export async function loadPrograms(conn: Conn, where?: Parameters<ReturnType<Db["select"]>["where"]>[0]): Promise<Program[]> {
  const q = conn.select({ p: s.programs, firmName: s.firms.name }).from(s.programs).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId));
  const rows = where ? await q.where(where) : await q;
  return rows.map((r) => toProgram(r.p, r.firmName));
}

export async function loadProgram(conn: Conn, id: string): Promise<Program | null> {
  const [p] = await loadPrograms(conn, eq(s.programs.id, id));
  return p ?? null;
}

export function rowToPreferences(p: typeof s.preferences.$inferSelect | undefined): Preferences {
  return {
    industries: (p?.industries ?? []) as Preferences["industries"], programTypes: (p?.programTypes ?? []) as Preferences["programTypes"],
    priorityFirms: p?.priorityFirms ?? [], excludedFirms: p?.excludedFirms ?? [], autopilotLevel: (p?.autopilotLevel ?? 1) as Preferences["autopilotLevel"],
    runFrequency: (p?.runFrequency ?? "daily") as Preferences["runFrequency"], maxSubmissionsPerRun: p?.maxSubmissionsPerRun ?? 15,
    digestChannel: (p?.digestChannel ?? "email") as Preferences["digestChannel"], digestTime: p?.digestTime ?? "07:30",
    quietUntil: p?.quietUntil ?? null, showLowFit: p?.showLowFit ?? false, alwaysReviewEssays: p?.alwaysReviewEssays ?? false,
  };
}

/** Everything the matcher, drafter and filler need. Decrypts sensitive fields. */
export async function loadStudentContext(conn: Conn, userId: string): Promise<StudentContext | null> {
  const [u] = await conn.select().from(s.users).where(eq(s.users.id, userId));
  if (!u) return null;
  const [prof] = await conn.select().from(s.studentProfiles).where(eq(s.studentProfiles.userId, userId));
  const [pref] = await conn.select().from(s.preferences).where(eq(s.preferences.userId, userId));
  const [wa] = await conn.select().from(s.workAuthorization).where(eq(s.workAuthorization.userId, userId));
  const [el] = await conn.select().from(s.eligibilityPrivate).where(eq(s.eligibilityPrivate.userId, userId));
  const [resume] = await conn.select().from(s.resumes).where(and(eq(s.resumes.userId, userId), eq(s.resumes.isMaster, true))).orderBy(sql`created_at desc`).limit(1);
  const samples = await conn.select().from(s.writingSamples).where(eq(s.writingSamples.userId, userId));
  const [voice] = await conn.select().from(s.voiceProfiles).where(eq(s.voiceProfiles.userId, userId));

  const interview: VoiceInterview = {};
  for (const w of samples) {
    if (w.kind === "interview_why_industry") interview.whyIndustry = w.text;
    if (w.kind === "interview_led") interview.ledSomething = w.text;
    if (w.kind === "interview_proud") interview.proudOf = w.text;
  }
  const workAuth = wa ? { ...decryptJson<WorkAuthorization>(wa.dataEnc)!, confirmedAt: wa.confirmedAt } : null;

  return {
    profile: {
      userId, firstName: prof?.firstName ?? "", lastName: prof?.lastName ?? "", preferredName: prof?.preferredName ?? null, email: u.email,
      phone: prof?.phoneEnc ? decryptJson<string>(prof.phoneEnc) : null, school: prof?.school ?? "", classYear: prof?.classYear ?? 1,
      gradMonth: prof?.gradMonth ?? 5, gradYear: prof?.gradYear ?? new Date().getFullYear() + 4, majors: prof?.majors ?? [], minors: prof?.minors ?? [],
      gpa: prof?.gpa ?? null, gpaShareMode: prof?.gpaShareMode ?? "if_asked", locationCity: prof?.locationCity ?? null, relocate: prof?.relocate ?? true,
      preferredCities: prof?.preferredCities ?? [], links: prof?.links ?? {}, timezone: prof?.timezone ?? "America/Los_Angeles",
    },
    preferences: rowToPreferences(pref),
    workAuth,
    eligibility: el ? decryptJson<EligibilityPrivate>(el.dataEnc) : null,
    resume: resume?.parsed ?? null,
    resumeFile: resume ? { path: resume.storagePath, filename: resume.filename } : null,
    interview,
    writingSamples: samples.filter((w) => w.kind === "sample").map((w) => w.text),
    voice: voice?.profile ?? null,
  };
}

export async function saveWorkAuthorization(conn: Conn, userId: string, wa: WorkAuthorization) {
  const dataEnc = encryptJson({ ...wa, confirmedAt: undefined });
  const confirmedAt = new Date().toISOString();
  await conn.insert(s.workAuthorization).values({ userId, dataEnc, confirmedAt }).onConflictDoUpdate({ target: s.workAuthorization.userId, set: { dataEnc, confirmedAt, updatedAt: confirmedAt } });
}

export async function saveEligibility(conn: Conn, userId: string, e: EligibilityPrivate) {
  const dataEnc = encryptJson(e);
  await conn.insert(s.eligibilityPrivate).values({ userId, dataEnc }).onConflictDoUpdate({ target: s.eligibilityPrivate.userId, set: { dataEnc, updatedAt: new Date().toISOString() } });
}

export async function audit(conn: Conn, actor: string, action: string, target?: string, payload: Record<string, unknown> = {}) {
  await conn.insert(s.auditLog).values({ actor, action, target, payload });
}

export interface KillSwitchQuery { ats?: string; firmId?: string; userId?: string }

/** True if auto-submit is blocked for this combination. Checked right before every submit click. */
export async function killSwitchOn(conn: Conn, q: KillSwitchQuery): Promise<{ on: boolean; scope?: string }> {
  if (!env.autoSubmitGlobalEnabled) return { on: true, scope: "env" };
  const conds = [and(eq(s.killSwitches.scope, "global"), eq(s.killSwitches.key, "*"))];
  if (q.ats) conds.push(and(eq(s.killSwitches.scope, "ats"), eq(s.killSwitches.key, q.ats)));
  if (q.firmId) conds.push(and(eq(s.killSwitches.scope, "firm"), eq(s.killSwitches.key, q.firmId)));
  if (q.userId) conds.push(and(eq(s.killSwitches.scope, "user"), eq(s.killSwitches.key, q.userId)));
  const rows = await conn.select().from(s.killSwitches).where(and(or(...conds), eq(s.killSwitches.enabled, true)));
  if (rows.length) return { on: true, scope: rows[0]!.scope };
  if (q.userId) {
    const [u] = await conn.select({ paused: s.users.paused }).from(s.users).where(eq(s.users.id, q.userId));
    if (u?.paused) return { on: true, scope: "user_paused" };
  }
  return { on: false };
}

export async function setKillSwitch(conn: Conn, scope: "global" | "ats" | "firm" | "user", key: string, enabled: boolean, setBy: string) {
  await conn.insert(s.killSwitches).values({ scope, key, enabled, setBy }).onConflictDoUpdate({ target: [s.killSwitches.scope, s.killSwitches.key], set: { enabled, setBy, setAt: new Date().toISOString() } });
  await audit(conn, setBy, "kill_switch", `${scope}:${key}`, { enabled });
}

/** Active pass for entitlements, or null (free). */
export async function activePass(conn: Conn, userId: string, at = new Date()) {
  const rows = await conn.select().from(s.passes).where(and(eq(s.passes.userId, userId), sql`starts_at <= ${at.toISOString()} and ends_at > ${at.toISOString()} and refunded_at is null`)).orderBy(sql`ends_at desc`).limit(1);
  return rows[0] ?? null;
}

export async function firmsByIds(conn: Conn, ids: string[]) {
  if (!ids.length) return [];
  return conn.select().from(s.firms).where(inArray(s.firms.id, ids));
}

export { getDb };
