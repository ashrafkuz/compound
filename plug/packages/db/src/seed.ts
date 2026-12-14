// Synthetic seed data only. No real students. Firm names are fictional.
import { eq } from "drizzle-orm";
import { makeStudent, PLANS, type StudentContext } from "@plug/core";
import { getDb, type Db } from "./client";
import * as s from "./schema";
import { saveEligibility, saveWorkAuthorization } from "./repo";

export const MOCK_ATS_URL = () => process.env.MOCK_ATS_URL ?? "http://localhost:4100";

const FIRM_NAMES = [
  "Example Capital", "Northgate Partners", "Bluefin Advisory", "Harborview Securities", "Larkspur Consulting", "Meridian Strategy Group",
  "Copperline Tech", "Tidepool Labs", "Granite Peak Capital", "Saltmarsh Asset Management", "Redwood Ridge Ventures", "Quarry Hill Bank",
  "Brightwater Analytics", "Foxglove Software", "Ironbark Trading", "Juniper Lane Consulting", "Kestrel Data", "Lantern Street Partners",
  "Mosswood Fellowship Fund", "Oakline Scholars Foundation",
];
const ATS: Array<"greenhouse" | "lever" | "ashby"> = ["greenhouse", "lever", "ashby"];
const TYPES = ["early_insight", "diversity", "sophomore_internship", "summer_internship", "fellowship", "case_competition", "scholarship", "research"] as const;
const TRACKS = ["finance_ib", "finance_st", "finance_am", "finance_pe_vc", "consulting", "tech_swe", "tech_pm", "tech_data"] as const;
const CITIES = ["New York, NY", "San Francisco, CA", "Chicago, IL", "Remote", "Los Angeles, CA", "Boston, MA"];

export function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function applyUrlFor(ats: string, board: string, jobId: string) {
  const base = MOCK_ATS_URL();
  if (ats === "greenhouse") return `${base}/greenhouse/${board}/jobs/${jobId}`;
  if (ats === "lever") return `${base}/lever/${board}/${jobId}`;
  return `${base}/ashby/${board}/${jobId}`;
}

export const SYNTHETIC_STUDENTS: Array<{ email: string; ctx: StudentContext; role?: "admin" }> = [
  { email: "maya.testwell@berkeley.edu", ctx: makeStudent(), role: undefined },
  {
    email: "dev.synthetic@berkeley.edu",
    ctx: makeStudent({
      profile: { userId: "", firstName: "Dev", lastName: "Synthetic", email: "dev.synthetic@berkeley.edu", classYear: 2, gradYear: 2029, majors: ["EECS"], minors: [], relocate: false, locationCity: "San Francisco, CA", preferredCities: ["San Francisco"] },
      preferences: { industries: ["tech_swe", "tech_data"], programTypes: ["sophomore_internship", "summer_internship"], autopilotLevel: 2 },
      workAuth: { status: "visa", visaType: "F-1", needsSponsorshipNow: false, needsSponsorshipFuture: true },
      eligibility: null,
    }),
  },
  {
    email: "rosa.example@berkeley.edu",
    ctx: makeStudent({
      profile: { userId: "", firstName: "Rosa", lastName: "Example", email: "rosa.example@berkeley.edu", classYear: 1, majors: ["Business Administration"] },
      preferences: { industries: ["consulting"], programTypes: ["early_insight", "diversity", "case_competition"], autopilotLevel: 3 },
      eligibility: { firstGen: true, gender: "Woman", raceEthnicity: ["Hispanic or Latino"], veteran: false, disability: false, lgbtq: null, lowIncome: true, eeoAnswerMode: { gender: "answer", raceEthnicity: "answer" }, useForMatching: true },
    }),
  },
  {
    email: "sam.fixture@berkeley.edu",
    ctx: makeStudent({
      profile: { userId: "", firstName: "Sam", lastName: "Fixture", email: "sam.fixture@berkeley.edu", classYear: 3, gradYear: 2028, majors: ["Statistics"] },
      preferences: { industries: ["finance_st", "tech_data"], programTypes: ["summer_internship", "fellowship"], autopilotLevel: 0 },
    }),
  },
  {
    email: "admin.synthetic@berkeley.edu",
    role: "admin",
    ctx: makeStudent({
      profile: { userId: "", firstName: "Admin", lastName: "Synthetic", email: "admin.synthetic@berkeley.edu", classYear: 1 },
    }),
  },
];

export async function createStudent(db: Db, email: string, ctx: StudentContext, role: "student" | "admin" = "student"): Promise<string> {
  const [u] = await db.insert(s.users).values({ email, emailVerifiedEdu: true, role, handle: slugify(email.split("@")[0]!) }).onConflictDoUpdate({ target: s.users.email, set: { role } }).returning();
  const userId = u!.id;
  const p = ctx.profile;
  await db.insert(s.studentProfiles).values({
    userId, firstName: p.firstName, lastName: p.lastName, preferredName: p.preferredName, school: p.school, classYear: p.classYear,
    gradMonth: p.gradMonth, gradYear: p.gradYear, majors: p.majors, minors: p.minors, gpa: p.gpa ?? null, gpaShareMode: p.gpaShareMode,
    locationCity: p.locationCity, relocate: p.relocate, preferredCities: p.preferredCities, links: p.links, timezone: p.timezone,
    onboardingStep: 7, onboardingCompletedAt: new Date().toISOString(),
  }).onConflictDoNothing();
  const pr = ctx.preferences;
  await db.insert(s.preferences).values({
    userId, industries: pr.industries, programTypes: pr.programTypes, priorityFirms: pr.priorityFirms, excludedFirms: pr.excludedFirms,
    autopilotLevel: pr.autopilotLevel, runFrequency: pr.runFrequency, maxSubmissionsPerRun: pr.maxSubmissionsPerRun, digestChannel: pr.digestChannel,
    digestTime: pr.digestTime, showLowFit: pr.showLowFit, alwaysReviewEssays: pr.alwaysReviewEssays,
  }).onConflictDoNothing();
  if (ctx.workAuth) await saveWorkAuthorization(db, userId, ctx.workAuth);
  if (ctx.eligibility) await saveEligibility(db, userId, ctx.eligibility);
  if (ctx.resume) {
    const existing = await db.select().from(s.resumes).where(eq(s.resumes.userId, userId));
    if (!existing.length) await db.insert(s.resumes).values({ userId, storagePath: `${userId}/resume.pdf`, filename: `${p.firstName}_${p.lastName}_Resume.pdf`, mime: "application/pdf", parsed: { ...ctx.resume, name: `${p.firstName} ${p.lastName}`, email }, isMaster: true, approvedAt: new Date().toISOString() });
  }
  const existingSamples = await db.select().from(s.writingSamples).where(eq(s.writingSamples.userId, userId));
  if (!existingSamples.length) {
    for (const t of ctx.writingSamples) await db.insert(s.writingSamples).values({ userId, kind: "sample", text: t });
    if (ctx.interview.whyIndustry) await db.insert(s.writingSamples).values({ userId, kind: "interview_why_industry", text: ctx.interview.whyIndustry });
    if (ctx.interview.ledSomething) await db.insert(s.writingSamples).values({ userId, kind: "interview_led", text: ctx.interview.ledSomething });
    if (ctx.interview.proudOf) await db.insert(s.writingSamples).values({ userId, kind: "interview_proud", text: ctx.interview.proudOf });
  }
  await db.insert(s.consents).values({ userId, kind: "autopilot_level", value: String(pr.autopilotLevel), version: "seed", text: "seeded synthetic consent" });
  return userId;
}

/** 20 firms, 60 programs on the mock ATS, 5 synthetic students, plans. Idempotent. */
export async function seed(db: Db = getDb(), opts: { log?: (m: string) => void } = {}) {
  const log = opts.log ?? (() => {});
  for (const plan of Object.values(PLANS)) {
    await db.insert(s.plans).values({ code: plan.code, name: plan.name, priceCents: plan.priceCents, seasonMonths: plan.seasonMonths, features: plan.features }).onConflictDoUpdate({ target: s.plans.code, set: { name: plan.name, priceCents: plan.priceCents, features: plan.features } });
  }

  const [registry] = await db.insert(s.sources).values({ kind: "registry", name: "Seed registry (synthetic)", config: { synthetic: true } }).returning();
  const now = Date.now();
  let n = 0;
  for (let i = 0; i < FIRM_NAMES.length; i++) {
    const name = FIRM_NAMES[i]!;
    const slug = slugify(name);
    const ats = ATS[i % 3]!;
    const [firm] = await db.insert(s.firms).values({ name, slug, domains: [`${slug}.example`], atsType: ats, atsBoard: slug, careersUrl: `https://${slug}.example/careers` }).onConflictDoUpdate({ target: s.firms.slug, set: { name } }).returning();
    if (i === 0) await db.insert(s.firmRules).values({ firmId: firm!.id, cycle: "2027", maxAppsPerCandidate: 2, notes: "Synthetic cap for tests (mirrors a real two-application cap).", verifiedAt: new Date().toISOString() }).onConflictDoNothing();
    for (let j = 0; j < 3; j++) {
      const k = i * 3 + j;
      const type = TYPES[k % TYPES.length]!;
      const track = TRACKS[k % TRACKS.length]!;
      const jobId = String(1000 + k);
      const title = `${["Sophomore", "Early Insight", "Summer"][j]} ${type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} (${track.split("_").pop()!.toUpperCase()})`;
      const closesInDays = [5, 20, 45, 90, -3][k % 5]!;
      const values = {
        firmId: firm!.id, programKey: `${slug}:${slugify(title)}`, title, programType: type, track,
        locations: [CITIES[k % CITIES.length]!], classYears: [[1, 2], [2], [1, 2, 3], [3, 4], []][k % 5]!,
        eligibilityGroups: type === "diversity" ? (k % 2 ? ["first_gen"] : ["women", "urm"]) : [],
        workAuthRule: (["any", "no_sponsorship", "require_us_person", "any", "unknown"] as const)[k % 5]!,
        opensAt: new Date(now - 30 * 86400000).toISOString(), closesAt: new Date(now + closesInDays * 86400000).toISOString(),
        rolling: k % 7 === 0, applyUrl: applyUrlFor(ats, slug, jobId), atsType: ats, requisitionId: jobId,
        description: `A synthetic ${type.replace(/_/g, " ")} for testing Plug. ${name} runs it for underclassmen interested in ${track.replace(/_/g, " ")}.`,
        status: (closesInDays < 0 ? "closed" : "live") as "live" | "closed", confidence: 1, foundFirst: k % 4 === 0, sourceId: registry!.id,
      };
      await db.insert(s.programs).values(values).onConflictDoNothing();
      n++;
    }
  }
  log(`seeded ${FIRM_NAMES.length} firms and ${n} programs`);

  for (const st of SYNTHETIC_STUDENTS) {
    await createStudent(db, st.email, st.ctx, st.role ?? "student");
  }
  log(`seeded ${SYNTHETIC_STUDENTS.length} synthetic students`);
}
