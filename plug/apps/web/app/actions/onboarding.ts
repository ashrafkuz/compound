"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod/v4";
import { INDUSTRIES, LIMITS, PROGRAM_TYPES, JOBS, encryptJson, type EligibilityPrivate, type ResumeParsed, type WorkAuthorization } from "@plug/core";
import { getStorage, saveEligibility, saveWorkAuthorization, withUser, type Tx } from "@plug/db";
import { consents, preferences, resumes, studentProfiles, voiceProfiles, writingSamples } from "@plug/db/schema";
import { requireUser } from "@/lib/session";
import { bool, csvList, int, lines, list, optStr, str } from "@/lib/forms";
import { buildVoiceProfile, normalizeParsed, parseResume, sampleFileToText } from "@/lib/integrations";
import { needsConsent, consentedLevel, recordAutopilotConsent, SMS_CONSENT_TEXT } from "@/lib/consent";
import { getEntitlements } from "@/lib/entitlements-db";
import { assertEntitled, EntitlementError } from "@/lib/entitlements";
import { applyCompletionRewards } from "@/lib/promos";
import { enqueue } from "@/lib/queue";

export interface StepState { error?: string; ok?: boolean }

async function markStep(tx: Tx, userId: string, step: number) {
  const [p] = await tx.select({ s: studentProfiles.onboardingStep }).from(studentProfiles).where(eq(studentProfiles.userId, userId));
  if (!p) await tx.insert(studentProfiles).values({ userId, onboardingStep: step });
  else if (p.s < step) await tx.update(studentProfiles).set({ onboardingStep: step }).where(eq(studentProfiles.userId, userId));
}

function next(step: number): never {
  redirect(`/onboarding/${step + 1}?done=${step}`);
}

// ---------- 1. resume ----------

const RESUME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export async function uploadResumeAction(_prev: StepState, form: FormData): Promise<StepState> {
  const user = await requireUser();
  const file = form.get("resume");
  if (!(file instanceof File) || file.size === 0) return { error: "Pick a PDF or Word file." };
  if (file.size > LIMITS.resumeMaxBytes) return { error: "That file is over 5 MB. Try exporting a smaller PDF." };
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!RESUME_TYPES[ext]) return { error: "Plug reads PDF and DOCX files. Export your resume as one of those." };
  const data = Buffer.from(await file.arrayBuffer());
  if (ext === "pdf" && data.subarray(0, 5).toString("latin1") !== "%PDF-") return { error: "That file doesn't look like a PDF." };
  if (ext === "docx" && data.readUInt32LE(0) !== 0x04034b50) return { error: "That file doesn't look like a Word document." };

  const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const path = `${user.userId}/${randomUUID()}-${safeName}`;
  await getStorage().put("resumes", path, data, RESUME_TYPES[ext]);
  const outcome = await parseResume({ data, mime: RESUME_TYPES[ext]!, filename: file.name });
  await withUser(user.userId, async (tx) => {
    await tx.update(resumes).set({ isMaster: false }).where(and(eq(resumes.userId, user.userId), eq(resumes.isMaster, true)));
    await tx.insert(resumes).values({ userId: user.userId, storagePath: path, filename: safeName, mime: RESUME_TYPES[ext], parsed: outcome.parsed, isMaster: true });
  });
  redirect(`/onboarding/1?review=1&via=${outcome.via}${outcome.note ? "&thin=1" : ""}`);
}

function entries(form: FormData, prefix: string, max = 8) {
  const out: Array<Record<string, string>> = [];
  for (let i = 0; i < max; i++) {
    const e: Record<string, string> = {};
    for (const [k, v] of form.entries()) {
      if (typeof v === "string" && k.startsWith(`${prefix}.${i}.`)) e[k.slice(prefix.length + String(i).length + 2)] = v.trim().slice(0, 2000);
    }
    if (Object.values(e).some(Boolean)) out.push(e);
  }
  return out;
}

const num = (s: string | undefined) => (s && Number.isFinite(Number(s)) && s.trim() !== "" ? Number(s) : undefined);

export async function saveResumeAction(form: FormData) {
  const user = await requireUser();
  const parsed: ResumeParsed = normalizeParsed({
    name: str(form, "name", 120) || undefined,
    email: str(form, "email", 254) || undefined,
    phone: str(form, "phone", 40) || undefined,
    education: entries(form, "edu").filter((e) => e.school).map((e) => ({
      school: e.school!, degree: e.degree || undefined, major: e.major || undefined, gradMonth: num(e.gradMonth), gradYear: num(e.gradYear), gpa: num(e.gpa),
    })),
    experience: entries(form, "exp").filter((e) => e.org || e.title).map((e) => ({ org: e.org ?? "", title: e.title ?? "", start: e.start || undefined, end: e.end || undefined, bullets: (e.bullets ?? "").split("\n").map((b) => b.replace(/^[-*•]\s*/, "").trim()).filter(Boolean) })),
    leadership: entries(form, "lead").filter((e) => e.org || e.title).map((e) => ({ org: e.org ?? "", title: e.title ?? "", start: e.start || undefined, end: e.end || undefined, bullets: (e.bullets ?? "").split("\n").map((b) => b.replace(/^[-*•]\s*/, "").trim()).filter(Boolean) })),
    skills: csvList(form, "skills", 60),
    awards: lines(form, "awards"),
    links: lines(form, "links").map((l) => { const [label, url] = l.includes("|") ? l.split("|") : ["Link", l]; return { label: (label ?? "Link").trim(), url: (url ?? "").trim() }; }).filter((l) => /^https?:\/\//.test(l.url)),
  });
  await withUser(user.userId, async (tx) => {
    const [r] = await tx.select().from(resumes).where(and(eq(resumes.userId, user.userId), eq(resumes.isMaster, true)));
    if (!r) throw new Error("no resume");
    await tx.update(resumes).set({ parsed, approvedAt: new Date().toISOString() }).where(eq(resumes.id, r.id));
    // Prefill empty profile fields from the resume. The student checks them on the next step.
    const [p] = await tx.select().from(studentProfiles).where(eq(studentProfiles.userId, user.userId));
    const [first, ...rest] = (parsed.name ?? "").split(/\s+/);
    const edu = parsed.education[0];
    const patch: Partial<typeof studentProfiles.$inferInsert> = {};
    if (!p?.firstName && first) patch.firstName = first;
    if (!p?.lastName && rest.length) patch.lastName = rest.join(" ");
    if (!p?.gradYear && edu?.gradYear) patch.gradYear = edu.gradYear;
    if (!p?.gradMonth && edu?.gradMonth) patch.gradMonth = edu.gradMonth;
    if (!p?.majors?.length && edu?.major) patch.majors = [edu.major];
    if (p?.gpa == null && edu?.gpa) patch.gpa = edu.gpa;
    if (!p?.phoneEnc && parsed.phone) patch.phoneEnc = encryptJson(parsed.phone);
    if (!p?.school && edu?.school) patch.school = edu.school;
    const links = Object.fromEntries(parsed.links.map((l) => [l.label.toLowerCase(), l.url]));
    if (!Object.keys(p?.links ?? {}).length && Object.keys(links).length) patch.links = links;
    if (Object.keys(patch).length) await tx.update(studentProfiles).set(patch).where(eq(studentProfiles.userId, user.userId));
    await markStep(tx, user.userId, 1);
  });
  next(1);
}

// ---------- 2. basics ----------

const Basics = z.object({
  firstName: z.string().min(1, "Add your first name.").max(80),
  lastName: z.string().max(80),
  preferredName: z.string().max(80).nullable(),
  school: z.string().min(2, "Add your school.").max(120),
  classYear: z.number().int().min(1).max(5),
  gradMonth: z.number().int().min(1).max(12),
  gradYear: z.number().int().min(2024).max(2040),
  gpa: z.number().min(0).max(4.5).nullable(),
});

export async function saveBasicsAction(_prev: StepState, form: FormData): Promise<StepState> {
  const user = await requireUser();
  const gpaRaw = str(form, "gpa", 10);
  const parsed = Basics.safeParse({
    firstName: str(form, "firstName", 80), lastName: str(form, "lastName", 80), preferredName: optStr(form, "preferredName", 80),
    school: str(form, "school", 120), classYear: int(form, "classYear", 1, 5), gradMonth: int(form, "gradMonth", 1, 12), gradYear: int(form, "gradYear", 2024, 2040),
    gpa: gpaRaw ? Number(gpaRaw) : null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the highlighted fields." };
  const d = parsed.data;
  const phone = str(form, "phone", 40);
  const links: Record<string, string> = {};
  for (const k of ["linkedin", "github", "website"]) {
    const v = str(form, `link_${k}`, 300);
    if (/^https?:\/\//.test(v)) links[k] = v;
  }
  const tz = str(form, "timezone", 60);
  await withUser(user.userId, async (tx) => {
    await tx.update(studentProfiles).set({
      firstName: d.firstName, lastName: d.lastName, preferredName: d.preferredName, school: d.school, classYear: d.classYear,
      gradMonth: d.gradMonth, gradYear: d.gradYear, gpa: d.gpa, gpaShareMode: (["always", "if_asked", "never"].includes(str(form, "gpaShareMode")) ? str(form, "gpaShareMode") : "if_asked") as "always" | "if_asked" | "never",
      majors: csvList(form, "majors", 4), minors: csvList(form, "minors", 4), locationCity: optStr(form, "locationCity", 120), relocate: bool(form, "relocate"),
      preferredCities: csvList(form, "preferredCities", 10), links, timezone: /^[A-Za-z_]+\/[A-Za-z_\/]+$/.test(tz) ? tz : "America/Los_Angeles",
      ...(phone ? { phoneEnc: encryptJson(phone) } : {}), updatedAt: new Date().toISOString(),
    }).where(eq(studentProfiles.userId, user.userId));
    await markStep(tx, user.userId, 2);
  });
  if (str(form, "redirect") === "settings") redirect("/settings?saved=basics");
  next(2);
}

// ---------- 3. what you want ----------

export async function saveWantsAction(form: FormData) {
  const user = await requireUser();
  const industries = list(form, "industries").filter((i) => (INDUSTRIES as string[]).includes(i));
  const programTypes = list(form, "programTypes").filter((i) => (PROGRAM_TYPES as string[]).includes(i));
  const uuid = /^[0-9a-f-]{36}$/i;
  const priorityFirms = list(form, "priorityFirms", 100).filter((f) => uuid.test(f));
  const excludedFirms = list(form, "excludedFirms", 200).filter((f) => uuid.test(f) && !priorityFirms.includes(f));
  await withUser(user.userId, async (tx) => {
    await tx.update(preferences).set({ industries, programTypes, priorityFirms, excludedFirms, updatedAt: new Date().toISOString() }).where(eq(preferences.userId, user.userId));
    await markStep(tx, user.userId, 3);
  });
  if (str(form, "redirect") === "settings") redirect("/settings?saved=wants");
  next(3);
}

// ---------- 4. eligibility and EEO ----------

const triBool = (v: string) => (v === "yes" ? true : v === "no" ? false : null);
const mode = (form: FormData, k: string) => (str(form, `mode_${k}`) === "answer" ? "answer" : "decline") as "answer" | "decline";

export async function saveEligibilityAction(form: FormData) {
  const user = await requireUser();
  const e: EligibilityPrivate = {
    firstGen: triBool(str(form, "firstGen")),
    gender: optStr(form, "gender", 60),
    raceEthnicity: list(form, "raceEthnicity", 8).map((r) => r.slice(0, 60)),
    veteran: triBool(str(form, "veteran")),
    disability: triBool(str(form, "disability")),
    lgbtq: triBool(str(form, "lgbtq")),
    lowIncome: triBool(str(form, "lowIncome")),
    eeoAnswerMode: { gender: mode(form, "gender"), raceEthnicity: mode(form, "raceEthnicity"), veteran: mode(form, "veteran"), disability: mode(form, "disability"), lgbtq: mode(form, "lgbtq") },
    useForMatching: bool(form, "useForMatching"),
  };
  await withUser(user.userId, async (tx) => {
    await saveEligibility(tx, user.userId, e);
    await markStep(tx, user.userId, 4);
  });
  if (str(form, "redirect") === "settings") redirect("/settings?saved=eligibility");
  next(4);
}

// ---------- 5. work authorization ----------

const WorkAuth = z.object({
  status: z.enum(["us_citizen", "permanent_resident", "visa", "other"]),
  visaType: z.string().max(40).nullable(),
  needsSponsorshipNow: z.boolean(),
  needsSponsorshipFuture: z.boolean(),
});

export async function saveWorkAuthAction(_prev: StepState, form: FormData): Promise<StepState> {
  const user = await requireUser();
  const parsed = WorkAuth.safeParse({ status: str(form, "status"), visaType: optStr(form, "visaType", 40), needsSponsorshipNow: str(form, "sponsorNow") === "yes", needsSponsorshipFuture: str(form, "sponsorFuture") === "yes" });
  if (!parsed.success) return { error: "Pick the option that fits you." };
  if (parsed.data.status === "visa" && !parsed.data.visaType) return { error: "Add your visa type (for example F-1)." };
  if (!str(form, "sponsorNow") || !str(form, "sponsorFuture")) return { error: "Answer both sponsorship questions." };
  const wa: WorkAuthorization = { ...parsed.data, visaType: parsed.data.status === "visa" ? parsed.data.visaType : null };
  await withUser(user.userId, async (tx) => {
    await saveWorkAuthorization(tx, user.userId, wa);
    await markStep(tx, user.userId, 5);
  });
  if (str(form, "redirect") === "settings") redirect("/settings?saved=workauth");
  next(5);
}

// ---------- 6. voice ----------

export async function saveVoiceAction(_prev: StepState, form: FormData): Promise<StepState> {
  const user = await requireUser();
  const samples = list(form, "sample", 5).map((s) => s.slice(0, 20_000)).filter((s) => s.length >= 40);
  const uploads: Array<{ text: string; filename: string }> = [];
  for (const f of form.getAll("sampleFiles")) {
    if (!(f instanceof File) || f.size === 0) continue;
    if (f.size > LIMITS.resumeMaxBytes) return { error: `${f.name} is over 5 MB.` };
    const text = sampleFileToText(Buffer.from(await f.arrayBuffer()), f.name, f.type);
    if (text.length >= 40) uploads.push({ text, filename: f.name.slice(0, 120) });
  }
  const all = [...samples.map((text) => ({ text, filename: null as string | null })), ...uploads].slice(0, 5);
  const interview = { whyIndustry: str(form, "whyIndustry", 3000) || undefined, ledSomething: str(form, "ledSomething", 3000) || undefined, proudOf: str(form, "proudOf", 3000) || undefined };
  await withUser(user.userId, async (tx) => {
    if (all.length) {
      await tx.delete(writingSamples).where(and(eq(writingSamples.userId, user.userId), eq(writingSamples.kind, "sample")));
      for (const s of all) await tx.insert(writingSamples).values({ userId: user.userId, kind: "sample", text: s.text, sourceFilename: s.filename });
    }
    const kinds: Array<[keyof typeof interview, string]> = [["whyIndustry", "interview_why_industry"], ["ledSomething", "interview_led"], ["proudOf", "interview_proud"]];
    for (const [k, kind] of kinds) {
      const v = interview[k];
      if (!v) continue;
      await tx.delete(writingSamples).where(and(eq(writingSamples.userId, user.userId), eq(writingSamples.kind, kind)));
      await tx.insert(writingSamples).values({ userId: user.userId, kind, text: v });
    }
    const rows = await tx.select().from(writingSamples).where(eq(writingSamples.userId, user.userId));
    const sampleTexts = rows.filter((r) => r.kind === "sample").map((r) => r.text);
    const iv = {
      whyIndustry: rows.find((r) => r.kind === "interview_why_industry")?.text,
      ledSomething: rows.find((r) => r.kind === "interview_led")?.text,
      proudOf: rows.find((r) => r.kind === "interview_proud")?.text,
    };
    if (sampleTexts.length || iv.whyIndustry || iv.ledSomething || iv.proudOf) {
      const [existing] = await tx.select().from(voiceProfiles).where(eq(voiceProfiles.userId, user.userId));
      const profile = await buildVoiceProfile({ samples: sampleTexts, interview: iv, personalRules: existing?.profile.personalRules ?? [], strict: existing?.profile.strict ?? false });
      await tx.insert(voiceProfiles).values({ userId: user.userId, profile }).onConflictDoUpdate({ target: voiceProfiles.userId, set: { profile, version: (existing?.version ?? 0) + 1, updatedAt: new Date().toISOString() } });
    }
    await markStep(tx, user.userId, 6);
  });
  if (str(form, "redirect") === "voice") redirect("/voice?saved=1");
  next(6);
}

// ---------- 7. settings + finish ----------

export async function finishOnboardingAction(_prev: StepState, form: FormData): Promise<StepState> {
  const user = await requireUser();
  const level = int(form, "autopilotLevel", 0, 3) ?? 1;
  const ent = await getEntitlements(user.userId);
  try {
    assertEntitled(ent, "autopilot_level", level);
    const freq = str(form, "runFrequency") || (ent.paid || ent.foundingEligible ? "daily" : "weekly");
    assertEntitled(ent, "run_frequency", freq);
    const smsOptIn = bool(form, "smsOptIn");
    if (smsOptIn) assertEntitled(ent, "sms");
    const phone = str(form, "smsPhone", 40);
    if (smsOptIn && !/^\+?[\d\s().-]{10,}$/.test(phone)) return { error: "Add a phone number for texts." };

    const result = await withUser(user.userId, async (tx) => {
      const consented = await consentedLevel(tx, user.userId);
      if (needsConsent(consented, level) && !bool(form, "autopilotConsent")) return { error: "Read the note under your autopilot level and check the box to agree." };
      await recordAutopilotConsent(tx, user.userId, level);
      const quiet = str(form, "quietUntil", 10);
      await tx.update(preferences).set({
        autopilotLevel: level,
        runFrequency: freq,
        digestChannel: smsOptIn ? "email_sms" : "email",
        digestTime: /^\d{2}:\d{2}$/.test(str(form, "digestTime")) ? str(form, "digestTime") : "07:30",
        maxSubmissionsPerRun: int(form, "maxPerRun", 1, LIMITS.perStudent.submissionsPerRun) ?? 15,
        quietUntil: /^\d{4}-\d{2}-\d{2}$/.test(quiet) ? quiet : null,
        ...(smsOptIn ? { smsOptInAt: new Date().toISOString(), smsConsentText: SMS_CONSENT_TEXT } : {}),
        updatedAt: new Date().toISOString(),
      }).where(eq(preferences.userId, user.userId));
      if (smsOptIn) {
        await tx.update(studentProfiles).set({ phoneEnc: encryptJson(phone) }).where(eq(studentProfiles.userId, user.userId));
        await tx.insert(consents).values({ userId: user.userId, kind: "sms", value: "opt_in", version: "2026-12-14", text: SMS_CONSENT_TEXT });
      }
      const [prof] = await tx.select({ done: studentProfiles.onboardingCompletedAt }).from(studentProfiles).where(eq(studentProfiles.userId, user.userId));
      await tx.update(studentProfiles).set({ onboardingStep: 7, onboardingCompletedAt: prof?.done ?? new Date().toISOString() }).where(eq(studentProfiles.userId, user.userId));
      const [res] = await tx.select({ id: resumes.id }).from(resumes).where(and(eq(resumes.userId, user.userId), ne(resumes.isMaster, false)));
      return { ok: true, firstTime: !prof?.done, hasResume: Boolean(res) };
    });
    if ("error" in result) return { error: result.error };
    if (!result.hasResume) redirect("/onboarding/1?need=resume");
    let rewards = { founding: false, referral: false };
    if (result.firstTime) rewards = await applyCompletionRewards(user.userId);
    const q = await enqueue(JOBS.runStudent, { userId: user.userId, reason: "onboarding" }, { singletonKey: `run:${user.userId}:onboarding` });
    redirect(`/onboarding/done?level=${level}&queued=${q.ok ? 1 : 0}${rewards.founding ? "&founding=1" : ""}${rewards.referral ? "&referral=1" : ""}`);
  } catch (e) {
    if (e instanceof EntitlementError) return { error: e.message };
    throw e;
  }
}
