// Drizzle mirror of migrations/*.sql. The SQL files are the source of truth (they carry RLS).
import { sql } from "drizzle-orm";
import { boolean, customType, date, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });
const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const arr = (name: string) => text(name).array().notNull().default(sql`'{}'`);

export const users = pgTable("users", {
  id: id(), email: text("email").notNull().unique(), emailVerifiedEdu: boolean("email_verified_edu").notNull().default(false),
  role: text("role").$type<"student" | "admin" | "sponsor_admin">().notNull().default("student"), handle: text("handle").unique(),
  autoSubmitEnabled: boolean("auto_submit_enabled").notNull().default(false), paused: boolean("paused").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(), deletedAt: ts("deleted_at"),
});

export const authTokens = pgTable("auth_tokens", {
  id: id(), email: text("email").notNull(), tokenHash: text("token_hash").notNull().unique(), expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"), meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}), createdAt: ts("created_at").notNull().defaultNow(),
});

export const studentProfiles = pgTable("student_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  firstName: text("first_name"), lastName: text("last_name"), preferredName: text("preferred_name"), phoneEnc: text("phone_enc"),
  school: text("school"), classYear: integer("class_year"), gradMonth: integer("grad_month"), gradYear: integer("grad_year"),
  majors: arr("majors"), minors: arr("minors"), gpa: numeric("gpa", { precision: 3, scale: 2, mode: "number" }),
  gpaShareMode: text("gpa_share_mode").$type<"always" | "if_asked" | "never">().notNull().default("if_asked"),
  locationCity: text("location_city"), relocate: boolean("relocate").notNull().default(true), preferredCities: arr("preferred_cities"),
  links: jsonb("links").$type<Record<string, string>>().notNull().default({}), timezone: text("timezone").notNull().default("America/Los_Angeles"),
  onboardingStep: integer("onboarding_step").notNull().default(0), onboardingCompletedAt: ts("onboarding_completed_at"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const workAuthorization = pgTable("work_authorization", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  dataEnc: text("data_enc").notNull(), confirmedAt: ts("confirmed_at"), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const eligibilityPrivate = pgTable("eligibility_private", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  dataEnc: text("data_enc").notNull(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const resumes = pgTable("resumes", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  storagePath: text("storage_path").notNull(), filename: text("filename").notNull(), mime: text("mime"),
  parsed: jsonb("parsed").$type<import("@plug/core").ResumeParsed>(), isMaster: boolean("is_master").notNull().default(true),
  variantOf: uuid("variant_of"), track: text("track"), approvedAt: ts("approved_at"), createdAt: ts("created_at").notNull().defaultNow(),
});

export const writingSamples = pgTable("writing_samples", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("sample"), text: text("text").notNull(), sourceFilename: text("source_filename"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const voiceProfiles = pgTable("voice_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  profile: jsonb("profile").$type<import("@plug/core").VoiceProfile>().notNull(), version: integer("version").notNull().default(1),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const preferences = pgTable("preferences", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  industries: arr("industries"), programTypes: arr("program_types"), priorityFirms: arr("priority_firms"), excludedFirms: arr("excluded_firms"),
  autopilotLevel: integer("autopilot_level").notNull().default(1), runFrequency: text("run_frequency").notNull().default("daily"),
  maxSubmissionsPerRun: integer("max_submissions_per_run").notNull().default(15), digestChannel: text("digest_channel").notNull().default("email"),
  digestTime: text("digest_time").notNull().default("07:30"), quietUntil: date("quiet_until", { mode: "string" }),
  showLowFit: boolean("show_low_fit").notNull().default(false), alwaysReviewEssays: boolean("always_review_essays").notNull().default(false),
  smsOptInAt: ts("sms_opt_in_at"), smsConsentText: text("sms_consent_text"), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const consents = pgTable("consents", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), value: text("value").notNull(), version: text("version").notNull(), text: text("text").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const firms = pgTable("firms", {
  id: id(), name: text("name").notNull(), slug: text("slug").notNull().unique(), domains: arr("domains"),
  atsType: text("ats_type"), atsBoard: text("ats_board"), careersUrl: text("careers_url"), createdAt: ts("created_at").notNull().defaultNow(),
});

export const firmRules = pgTable("firm_rules", {
  id: id(), firmId: uuid("firm_id").notNull().references(() => firms.id, { onDelete: "cascade" }), cycle: text("cycle").notNull(),
  maxAppsPerCandidate: integer("max_apps_per_candidate"), maxRolesPerCycle: integer("max_roles_per_cycle"), notes: text("notes"),
  sourceUrl: text("source_url"), verifiedAt: ts("verified_at"),
});

export const sources = pgTable("sources", {
  id: id(), kind: text("kind").$type<"ats_api" | "registry" | "page" | "community_list" | "scholarship" | "user_submitted">().notNull(),
  name: text("name").notNull(), config: jsonb("config").$type<Record<string, any>>().notNull().default({}),
  firmId: uuid("firm_id").references(() => firms.id, { onDelete: "set null" }), active: boolean("active").notNull().default(true),
  lastRunAt: ts("last_run_at"), lastStatus: text("last_status"), lastError: text("last_error"), lastCount: integer("last_count"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const programs = pgTable("programs", {
  id: id(), firmId: uuid("firm_id").notNull().references(() => firms.id, { onDelete: "cascade" }), programKey: text("program_key").notNull(),
  title: text("title").notNull(), programType: text("program_type").notNull(), track: text("track"), locations: arr("locations"),
  classYears: integer("class_years").array().notNull().default(sql`'{}'`), gradWindow: jsonb("grad_window").$type<{ from?: string; to?: string } | null>(),
  eligibilityGroups: arr("eligibility_groups"), workAuthRule: text("work_auth_rule").notNull().default("unknown"),
  opensAt: ts("opens_at"), closesAt: ts("closes_at"), rolling: boolean("rolling").notNull().default(false),
  applyUrl: text("apply_url").notNull(), atsType: text("ats_type").notNull().default("other"), requisitionId: text("requisition_id"),
  comp: text("comp"), description: text("description"), sourceId: uuid("source_id").references(() => sources.id, { onDelete: "set null" }),
  extractedAt: ts("extracted_at").notNull().defaultNow(), confidence: numeric("confidence", { mode: "number" }).notNull().default(1),
  foundFirst: boolean("found_first").notNull().default(false), status: text("status").$type<"draft" | "live" | "closed">().notNull().default("draft"),
  contentHash: text("content_hash"), createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const programCycles = pgTable("program_cycles", {
  id: id(), programKey: text("program_key").notNull(), cycle: text("cycle").notNull(), openedAt: ts("opened_at"), closedAt: ts("closed_at"),
});

export const qaItems = pgTable("qa_items", {
  id: id(), programId: uuid("program_id").notNull().references(() => programs.id, { onDelete: "cascade" }), reason: text("reason").notNull(),
  diff: jsonb("diff"), status: text("status").$type<"open" | "approved" | "rejected">().notNull().default("open"),
  reviewedBy: uuid("reviewed_by"), reviewedAt: ts("reviewed_at"), createdAt: ts("created_at").notNull().defaultNow(),
});

export const communityListings = pgTable("community_listings", {
  id: id(), sourceId: uuid("source_id").references(() => sources.id, { onDelete: "cascade" }), firmName: text("firm_name").notNull(),
  title: text("title").notNull(), url: text("url"), firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
});

export const matches = pgTable("matches", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  programId: uuid("program_id").notNull().references(() => programs.id, { onDelete: "cascade" }), fit: integer("fit").notNull(),
  reason: text("reason").notNull(), hidden: boolean("hidden").notNull().default(false), unknowns: arr("unknowns"),
  priority: numeric("priority", { mode: "number" }).notNull().default(0), inputHash: text("input_hash"), viewedAt: ts("viewed_at"),
  createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const answerBank = pgTable("answer_bank", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), questionText: text("question_text").notNull(),
  questionHash: text("question_hash").notNull(), questionType: text("question_type"), answerText: text("answer_text").notNull(),
  firmId: uuid("firm_id"), approvedAt: ts("approved_at").notNull().defaultNow(), source: text("source").$type<"drafted" | "edited" | "written">().notNull().default("drafted"),
});

export const applications = pgTable("applications", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  programId: uuid("program_id").notNull().references(() => programs.id, { onDelete: "cascade" }),
  status: text("status").$type<import("@plug/core").ApplicationStatus>().notNull().default("found"), autopilotLevelUsed: integer("autopilot_level_used"),
  resumeId: uuid("resume_id"), submittedAt: ts("submitted_at"), confirmation: jsonb("confirmation"), needsYouReason: text("needs_you_reason"),
  queueReasons: arr("queue_reasons"), capSlot: boolean("cap_slot").notNull().default(false), fillPlan: jsonb("fill_plan"), formSchema: jsonb("form_schema"),
  requisitionKey: text("requisition_key"), cycle: text("cycle"), createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const applicationAnswers = pgTable("application_answers", {
  id: id(), applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }), fieldId: text("field_id"),
  question: text("question").notNull(), questionType: text("question_type"), answer: text("answer").notNull(), evidence: jsonb("evidence"),
  factCheck: jsonb("fact_check"), lint: jsonb("lint"), voiceMatch: numeric("voice_match", { mode: "number" }), edited: boolean("edited").notNull().default(false),
  originalAnswer: text("original_answer"), createdAt: ts("created_at").notNull().defaultNow(), updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const applicationEvents = pgTable("application_events", {
  id: id(), applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }), kind: text("kind").notNull(),
  payload: jsonb("payload").$type<Record<string, any>>().notNull().default({}), screenshotPath: text("screenshot_path"), createdAt: ts("created_at").notNull().defaultNow(),
});

export const runs = pgTable("runs", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), startedAt: ts("started_at").notNull().defaultNow(),
  finishedAt: ts("finished_at"), status: text("status").notNull().default("running"), summary: jsonb("summary").$type<Record<string, any>>().notNull().default({}),
  costCents: numeric("cost_cents", { mode: "number" }).notNull().default(0), error: text("error"),
});

export const digests = pgTable("digests", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), sentAt: ts("sent_at").notNull().defaultNow(),
  channel: text("channel").notNull(), payload: jsonb("payload").notNull().default({}), forDate: date("for_date", { mode: "string" }).notNull(),
});

export const inboundEmails = pgTable("inbound_emails", {
  id: id(), userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }), receivedAt: ts("received_at").notNull().defaultNow(),
  fromAddr: text("from_addr"), subject: text("subject"), classification: text("classification"), firmGuess: text("firm_guess"), roleGuess: text("role_guess"),
  applicationId: uuid("application_id"), rawPath: text("raw_path"), bodyText: text("body_text"), placed: boolean("placed").notNull().default(false),
});

export const plans = pgTable("plans", {
  code: text("code").primaryKey(), name: text("name").notNull(), priceCents: integer("price_cents").notNull(), seasonMonths: integer("season_months").notNull(),
  features: jsonb("features").notNull().default({}),
});

export const sponsors = pgTable("sponsors", {
  id: id(), name: text("name").notNull(), kind: text("kind").$type<"club" | "program" | "career_center">().notNull(), contactEmail: text("contact_email"),
  seatsBought: integer("seats_bought").notNull().default(0), seatsUsed: integer("seats_used").notNull().default(0), code: text("code").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const passes = pgTable("passes", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), planCode: text("plan_code").notNull(),
  startsAt: ts("starts_at").notNull(), endsAt: ts("ends_at").notNull(), stripePaymentId: text("stripe_payment_id").unique(),
  stripeSessionId: text("stripe_session_id").unique(), sponsorId: uuid("sponsor_id"), promo: text("promo"), refundedAt: ts("refunded_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const referrals = pgTable("referrals", {
  id: id(), referrerId: uuid("referrer_id"), code: text("code").notNull(), referredUserId: uuid("referred_user_id"),
  source: text("source").$type<"creator" | "ambassador" | "friend">().notNull(), utm: jsonb("utm").$type<Record<string, string>>().notNull().default({}),
  activatedAt: ts("activated_at"), rewardedAt: ts("rewarded_at"), createdAt: ts("created_at").notNull().defaultNow(),
});

export const referralCodes = pgTable("referral_codes", {
  code: text("code").primaryKey(), ownerId: uuid("owner_id"), kind: text("kind").$type<"creator" | "ambassador" | "friend">().notNull(),
  label: text("label"), createdAt: ts("created_at").notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: id(), actor: text("actor").notNull(), action: text("action").notNull(), target: text("target"),
  payload: jsonb("payload").$type<Record<string, any>>().notNull().default({}), createdAt: ts("created_at").notNull().defaultNow(),
});

export const killSwitches = pgTable("kill_switches", {
  scope: text("scope").$type<"global" | "ats" | "firm" | "user">().notNull(), key: text("key").notNull(), enabled: boolean("enabled").notNull().default(false),
  setBy: text("set_by"), setAt: ts("set_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.scope, t.key] })]);

export const deletionRequests = pgTable("deletion_requests", {
  id: id(), userId: uuid("user_id").notNull(), email: text("email").notNull(), requestedAt: ts("requested_at").notNull().defaultNow(), completedAt: ts("completed_at"),
});

export const blobs = pgTable("blobs", {
  bucket: text("bucket").notNull(), path: text("path").notNull(), contentType: text("content_type"), data: bytea("data").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.bucket, t.path] })]);

// ---------- 0002_worker.sql (worker rate limiting). applications.approved_by and preferences.instant_alerts
// are read and written with SQL in apps/worker so the definitions above stay untouched. ----------
export const atsRateLimits = pgTable("ats_rate_limits", {
  boardKey: text("board_key").primaryKey(), lastSubmitAt: ts("last_submit_at").notNull(),
});

export const atsSessionLeases = pgTable("ats_session_leases", {
  id: id(), domain: text("domain").notNull(), holder: text("holder").notNull(), acquiredAt: ts("acquired_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
});
