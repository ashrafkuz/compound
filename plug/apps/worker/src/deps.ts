// Injectable dependencies for every worker step. Tests pass stubs; production builds them from the real
// packages with createDefaultDeps(). Interfaces mirror CONTRACTS.md so the worker compiles without the
// humanizer and ATS packages and so stubs stay honest.
import type {
  AtsType, Blocker, Confirmation, CostMeter, DraftedAnswer, FillPlan, FillResult, FormSchema, LlmClient, Program, QuestionType,
  StudentContext, SubmitPayload, SubmitResult, VoiceInterview, VoiceProfile, LengthLimit,
} from "@plug/core";
import { getLlm, sleep as coreSleep } from "@plug/core";
import { getDb, getStorage, type Db, type Storage } from "@plug/db";
import { sendEmail as realSendEmail, sendSms as realSendSms, type OutgoingEmail } from "@plug/email";

export interface BrowserSession { page: unknown; close(): Promise<void>; recordingUrl?: string | null }

export interface AtsAdapterLike {
  name: AtsType;
  detect(url: string, html: string): boolean;
  open(s: BrowserSession, url: string): Promise<void>;
  readForm(s: BrowserSession): Promise<FormSchema>;
  fill(s: BrowserSession, plan: FillPlan): Promise<FillResult>;
  screenshot(s: BrowserSession): Promise<Buffer[]>;
  submit(s: BrowserSession): Promise<SubmitResult>;
  readConfirmation(s: BrowserSession): Promise<Confirmation | null>;
  blockers(s: BrowserSession): Promise<Blocker[]>;
}

export interface AtsDeps {
  detectAts(url: string, html?: string): AtsType;
  getAdapter(ats: AtsType): AtsAdapterLike | null;
  buildFillPlan(form: FormSchema, ctx: StudentContext, answers: Array<{ fieldId: string; answer: string }>, resumeFilePath: string | null): { plan: FillPlan; missingRequired: string[] };
  /** Throws unless the URL is the mock ATS, or real submissions are allowed in production. */
  assertSubmitAllowed(url: string): void;
}

export interface DraftQuestion { fieldId: string; label: string; maxLength?: number; required?: boolean }

export interface DrafterDeps {
  draftAnswers(args: {
    ctx: StudentContext; program: Program; questions: DraftQuestion[];
    bank: Array<{ questionText: string; questionType: string | null; answerText: string; firmId: string | null }>;
    history: Array<{ questionType: string; answer: string; evidenceSources: string[] }>;
    firmPage?: { url: string; text: string } | null; llm?: LlmClient; meter?: CostMeter;
  }): Promise<Array<DraftedAnswer & { fieldId: string }>>;
  classifyQuestion?(label: string): { type: QuestionType; limit: LengthLimit | null };
}

export interface VoiceDeps {
  learnFromEdits(profile: VoiceProfile, edits: Array<{ before: string; after: string }>): VoiceProfile;
  buildVoiceProfile(input: { samples: string[]; interview: VoiceInterview; personalRules?: string[]; strict?: boolean }): VoiceProfile;
}

export interface WorkerDeps {
  db: Db;
  storage: Storage;
  llm: LlmClient;
  browser: { open(): Promise<BrowserSession> };
  ats: AtsDeps;
  drafter: DrafterDeps;
  voice?: VoiceDeps;
  /** Hand an approved/autopilot submission to the submit step. Default: run it inline. */
  enqueueSubmit?: (p: SubmitPayload) => Promise<void>;
  sendEmail: (e: OutgoingEmail) => Promise<unknown>;
  sendSms: (to: string, body: string, opts: { optedIn: boolean }) => Promise<unknown>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  /** Identifies this worker in leases and the audit log. */
  workerId: string;
}

export type PartialDeps = Partial<WorkerDeps> & Pick<WorkerDeps, "browser" | "ats" | "drafter">;

/** Fill in the plumbing (db, storage, llm, email, clock) around the injected engine pieces. */
export function withDefaults(d: PartialDeps): WorkerDeps {
  return {
    db: d.db ?? getDb(),
    storage: d.storage ?? getStorage(),
    llm: d.llm ?? getLlm(),
    sendEmail: d.sendEmail ?? realSendEmail,
    sendSms: d.sendSms ?? realSendSms,
    now: d.now ?? (() => new Date()),
    sleep: d.sleep ?? (async (ms: number) => { await coreSleep(ms); }),
    workerId: d.workerId ?? `worker-${process.pid}`,
    ...d,
  } as WorkerDeps;
}

/** Real engine: @plug/ats (Playwright adapters) and @plug/humanizer. Loaded lazily. */
export async function createDefaultDeps(over: Partial<WorkerDeps> = {}): Promise<WorkerDeps> {
  const atsName = "@plug/ats";
  const humName = "@plug/humanizer";
  const ats = (await import(/* @vite-ignore */ atsName)) as any;
  const hum = (await import(/* @vite-ignore */ humName)) as any;
  return withDefaults({
    browser: { open: () => ats.openBrowserSession() },
    ats: { detectAts: ats.detectAts, getAdapter: ats.getAdapter, buildFillPlan: ats.buildFillPlan, assertSubmitAllowed: ats.assertSubmitAllowed },
    drafter: { draftAnswers: hum.draftAnswers, classifyQuestion: hum.classifyQuestion },
    voice: { learnFromEdits: hum.learnFromEdits, buildVoiceProfile: hum.buildVoiceProfile },
    ...over,
  });
}
