# Package contracts

How the packages talk to each other. `packages/core` and `packages/db` are built and tested; read their
source before writing code (`packages/core/src/{types,ats,jobs}.ts`, `packages/core/src/llm/index.ts`,
`packages/db/src/{schema,repo,client,storage,seed}.ts`, `packages/db/migrations/0001_init.sql`).

## Ground rules for every package

- TypeScript ESM, strict. Packages are consumed from source (`main: ./src/index.ts`), no build step.
  Import siblings as `@plug/core`, `@plug/db`, etc. Use `zod/v4` for schemas (the Anthropic SDK's
  `zodOutputFormat` needs v4).
- All LLM calls go through `getLlm()` from `@plug/core` (`llm.json({ task, tier, system, prompt, schema, input })`).
  Never import the Anthropic SDK directly. Model IDs only in `packages/core/src/config/models.ts`.
- Every LLM task must also register a deterministic offline handler with `registerFakeHandler(task, fn)`
  (in a `fake.ts` imported by the package index) so tests and keyless local dev work end to end.
  Fake handlers read `req.input` (structured), not the prompt text, and must produce realistic,
  rule-abiding output (e.g. fake drafts must pass the linter and the fact checker using only
  facts from the student's records).
- Tests: Vitest, files `packages/<pkg>/test/*.test.ts` or `apps/worker/test/*.test.ts`. DB tests call
  `resetTestDb()` + `seed()` from `@plug/db` (database `plug_test` on localhost:54322; vitest.setup.ts sets env).
  Run from the repo root: `npx vitest run packages/<pkg>`.
- Hard rules in `docs/07-safety-legal-privacy.md` override everything. Never submit to a real ATS from
  code paths reachable in tests; real ATS hosts may only be submitted to when `env.allowRealSubmissions`.
- No em dashes in user-facing copy. Plug voice per `docs/05-brand-and-ui.md`.
- Don't run `pnpm install` for the whole workspace concurrently with others; if you need a dependency,
  `pnpm add <dep> --filter @plug/<pkg>` (retry once if the lockfile is busy).

## @plug/humanizer (packages/humanizer)

```ts
export function lint(text: string, opts: LintOptions): LintReport;          // port of tools/check_tells.py + docs/04 §6
export interface LintOptions { limit?: LengthLimit; firmName?: string; programTitle?: string; personalRules?: string[];
  strict?: boolean; history?: string[] /* last submitted answers, for sameness */ }
export function buildVoiceProfile(input: { samples: string[]; interview: VoiceInterview; personalRules?: string[]; strict?: boolean }): VoiceProfile; // deterministic stylometry, no LLM needed
export function voiceMatch(text: string, profile: VoiceProfile): number;    // 0..1
export function classifyQuestion(label: string): { type: QuestionType; limit: LengthLimit | null }; // rules first, LLM fallback optional
export async function draftAnswers(args: {
  ctx: StudentContext; program: Program; questions: Array<{ fieldId: string; label: string; maxLength?: number; required?: boolean }>;
  bank: Array<{ questionText: string; questionType: string | null; answerText: string; firmId: string | null }>;
  history: Array<{ questionType: string; answer: string; evidenceSources: string[] }>; // last answers, for evidence rotation + sameness
  firmPage?: { url: string; text: string } | null; llm?: LlmClient; meter?: CostMeter;
}): Promise<Array<DraftedAnswer & { fieldId: string }>>;
export async function regenerateAnswer(args: { ctx; program; question: string; questionType?: QuestionType; current: string; instruction?: string; limit?: LengthLimit; llm? }): Promise<DraftedAnswer>;
export async function factCheck(answer: string, ctx: StudentContext, firmFacts: Array<{fact:string;url:string}>, llm?): Promise<DraftedAnswer["factCheck"]>;
export async function parseResume(file: { data: Buffer; mime: string; filename: string }, llm?: LlmClient): Promise<ResumeParsed>;
export function learnFromEdits(profile: VoiceProfile, edits: Array<{ before: string; after: string }>): VoiceProfile;
```

## @plug/ats (packages/ats) and apps/mock-ats

```ts
export interface BrowserSession { page: import("playwright").Page; close(): Promise<void>; recordingUrl?: string | null }
export async function openBrowserSession(opts?: { provider?: "local" | "browserbase" }): Promise<BrowserSession>;
export function detectAts(url: string, html?: string): AtsType;
export function getAdapter(ats: AtsType): AtsAdapter | null;               // greenhouse, lever, ashby
export interface AtsAdapter { name: AtsType; detect(url, html): boolean; open(s, url): Promise<void>; readForm(s): Promise<FormSchema>;
  fill(s, plan: FillPlan): Promise<FillResult>; screenshot(s): Promise<Buffer[]>; submit(s): Promise<SubmitResult>;
  readConfirmation(s): Promise<Confirmation | null>; blockers(s): Promise<Blocker[]> }
export function buildFillPlan(form: FormSchema, ctx: StudentContext, answers: Array<{ fieldId: string; answer: string }>, resumeFilePath: string | null): { plan: FillPlan; missingRequired: string[] };
export function assertSubmitAllowed(url: string): void;                    // throws unless mock-ats host, or env.allowRealSubmissions
```
- Mock ATS (`apps/mock-ats`, port 4100, `MOCK_ATS_URL`): `/greenhouse/:board/jobs/:id`, `/lever/:board/:id`,
  `/ashby/:board/:id` apply pages that mimic each ATS's real markup closely enough for the adapters, plus
  listing APIs that mimic the real public ones: `/greenhouse/v1/boards/:board/jobs?content=true`,
  `/lever/v0/postings/:board?mode=json`, `/ashby/posting-api/job-board/:board`. Jobs come from the seed
  (`packages/db/src/seed.ts` job ids 1000 to 1059; mock-ats may generate its own deterministic job list from
  the same firm slugs and ids). Special ids trigger blockers: a job whose id ends in `7` shows a CAPTCHA,
  ending in `8` requires an account. Submitting stores the payload in memory and shows a confirmation page;
  `GET /__submissions` returns them (tests use it), `POST /__reset` clears them.

## @plug/sources (packages/sources)

```ts
export interface RawPosting { externalId: string; firmName: string; title: string; url: string; locations: string[]; description?: string; postedAt?: string; ats: AtsType; requisitionId?: string }
export interface ProgramDraft { /* Program fields minus id/firmId/status, plus firmName, programKey, confidence */ }
export async function fetchGreenhouse(board: string, f?: PoliteFetcher): Promise<RawPosting[]>; // + Lever, Ashby, SmartRecruiters, Workday (read-only)
export async function classifyPostings(postings: RawPosting[], llm?): Promise<ProgramDraft[]>;   // drops non-intern/non-early roles
export async function extractFromPage(url: string, html: string, llm?): Promise<ProgramDraft[]>;
export async function refreshCatalog(db: Db, opts?: { sourceIds?: string[]; fetcher?: PoliteFetcher; now?: Date }): Promise<RefreshSummary>; // upsert, diff, qa_items, program_cycles, close stale
export function forecastWindow(cycles: Array<{ cycle: string; openedAt: string | null; closedAt: string | null }>, nextCycle: string): { opensAt: string | null; closesAt: string | null; basis: string } | null;
export class PoliteFetcher { /* robots.txt, 1 req/s/domain, UA with contact email, backoff on 429/5xx, ETag cache */ }
export function importRegistryCsv(csv: string): ProgramDraft[];
```

## @plug/email (packages/email)

React Email templates + `render*` helpers returning `{ subject, html, text }`:
`renderMagicLink`, `renderWelcome`, `renderDigest(DigestData)`, `renderAlert`, `renderReceipt`.
`sendEmail({ to, subject, html, text })` uses Resend when `RESEND_API_KEY` is set, else logs (and stores the
last N in memory for tests via `sentEmails()`). Every email has unsubscribe + postal address (CAN-SPAM).
`sendSms(to, body)` via Twilio REST when configured, else logs.

## apps/worker

pg-boss on DATABASE_URL. Queue names in `@plug/core` `JOBS`. Each step idempotent, keyed by
(student_id, program_id, step). `submit` takes `pg_advisory_xact_lock(hashtext(user_id||requisition_key))`, re-checks
`applications`, re-checks kill switches (`killSwitchOn`) immediately before the click, and writes
`application_events` with screenshots in Storage bucket `screenshots`. Exposes pure functions for tests:
`runStudent(userId, deps)`, `submitApplication(applicationId, deps)`, `sendDigest(userId, forDate, deps)`,
`handleInboundEmail(id, deps)`, `deleteUserData(userId)`, `scoreFit(ctx, programs, llm)`.

## apps/web

Next.js App Router. Reads/writes student data through `withUser(userId, tx => ...)` (RLS enforced). Enqueues
work with pg-boss `send(JOBS.x, payload)`. Never calls ATS submit directly.
