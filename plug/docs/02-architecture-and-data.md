# 02. Architecture and data

## 1. Stack (verify current versions and pricing before installing)

| layer | choice | why |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | One repo for web, worker, extension and shared packages |
| Web app | Next.js (App Router) + TypeScript + Tailwind + shadcn/ui, deployed on Vercel | Fast to build, works as a PWA on phones |
| Database and auth | Supabase (Postgres, Auth magic links, Storage, row-level security) | One managed service; RLS keeps each student's data private |
| ORM and migrations | Drizzle ORM in `packages/db` | Typed schema shared by web and worker |
| Job queue and schedules | pg-boss on the same Postgres | No extra vendor; durable jobs, retries, cron |
| Worker | Node + TypeScript service (`apps/worker`) on Fly.io or Railway | Long-running crawls and browser sessions can't run in serverless functions |
| Browser automation | Playwright. Start with Browserbase-hosted sessions (session recordings help debugging); local Chromium in the worker as a fallback | Real browser for ATS forms; recordings double as audit evidence |
| LLM | Anthropic API via the official SDK. Small, fast model (Claude Haiku class) for extraction, classification and matching; stronger model (Claude Sonnet or Opus class) for drafting and the humanizer | Keep model IDs in `packages/core/src/config/models.ts`; check current IDs and prices at build time; use prompt caching for the long shared prompts |
| Email | Resend + React Email; inbound parsing for the forwarding address (Resend inbound or Postmark inbound) | Transactional digests and status-email ingestion |
| SMS (opt-in) | Twilio | Short digest text |
| Payments | Stripe Checkout (one-time payments), Stripe webhooks, promotion codes for sponsors | No subscriptions means no surprise renewals |
| Analytics | PostHog | Funnels from Instagram to signup to first submission |
| Errors | Sentry | Web and worker |
| Extension (phase 8) | WXT or Plasmo, Manifest V3 | Assisted fill on portals the server can't handle |

## 2. Repo layout

```
apps/
  web/            Next.js app: marketing pages, onboarding, queue, tracker, settings, admin
  worker/         crawlers, matchers, drafters, submitter, digest sender, inbound email parser
  mock-ats/       local fake Greenhouse/Lever/Ashby forms for tests (never hit real ATS in tests)
  extension/      phase 8
packages/
  db/             Drizzle schema, migrations, seed (synthetic data only)
  core/           types, config (models, limits, plans), matching rules, eligibility logic
  humanizer/      voice profile, drafting prompts, linter (port of tools/check_tells.py), fact checker
  ats/            ATS detection and adapters (greenhouse, lever, ashby, then workday, icims, ...)
  sources/        catalog connectors (ATS listing APIs, registry, page extractor, community lists)
  email/          React Email templates (digest, alerts, receipts)
  ui/             shared components and brand tokens (from brand/tokens.css)
```

## 3. Services and flows

### 3.1 Daily catalog refresh (global, 02:00 Pacific)
`sources.refresh` → for each active source, fetch → normalize → upsert `programs` → diff (new, changed, closed) → low-confidence or eligibility-changed records go to `qa_items` → the rest are published → `catalog.refreshed` event.

Per-domain politeness: honor robots.txt; at most 1 request per second per domain; send a descriptive User-Agent with a contact email; back off on 429 and 5xx; cache with ETag/Last-Modified.

### 3.2 Student run (per student, on their schedule)
`run.start(student)` → `match` (hard filters, then LLM fit) → for each new match under the plan's limits: `draft` (answer bank first, then the humanizer pipeline) → `fill` (browser session, adapter) → `check` (section 6 of the product spec) → `submit` or `queue` → `track` → `run.finish` writes a run summary used by the digest.

Each step is its own pg-boss job, idempotent and keyed by (student_id, program_id, step), so retries never double-submit. The submit step takes a Postgres advisory lock on (student_id, requisition_id) and checks `applications` before clicking submit.

### 3.3 Digest (per student, at their local time)
Reads run summaries, the queue, deadlines and status changes since the last digest → renders the React Email → sends → logs.

### 3.4 Inbound status emails
Forwarded email → inbound webhook → match the student by alias → LLM classifies the email (confirmation / assessment / interview / rejection / offer / other) and extracts the firm and role → match to an application → status event → optional instant alert. Unmatched emails go to a "Plug couldn't place this" tray in the tracker.

### 3.5 Kill switches
A global auto-submit switch, a per-ATS switch, a per-firm switch and a per-student pause, all checked inside the submit job right before the click.

## 4. Data model (Postgres; RLS on every student-owned table)

```
users                (id, email, email_verified_edu bool, created_at, role: student|admin|sponsor_admin)
student_profiles     (user_id PK, first_name, last_name, preferred_name, phone, school, class_year,
                      grad_month, grad_year, majors[], minors[], gpa numeric null, gpa_share_mode,
                      location_city, relocate bool, preferred_cities[], links jsonb, timezone)
work_authorization   (user_id PK, status enum, visa_type, needs_sponsorship_now bool,
                      needs_sponsorship_future bool, confirmed_at)
eligibility_private  (user_id PK, first_gen, gender, race_ethnicity[], veteran, disability, lgbtq,
                      low_income, eeo_answer_mode jsonb)        -- encrypted columns (pgsodium/Vault)
resumes              (id, user_id, storage_path, parsed jsonb, is_master bool, variant_of, track,
                      approved_at)
writing_samples      (id, user_id, kind, text, source_filename, created_at)
voice_profiles       (user_id PK, profile jsonb, version int, updated_at)   -- see docs/04
preferences          (user_id PK, industries[], program_types[], priority_firms[], excluded_firms[],
                      autopilot_level int, run_frequency, max_submissions_per_run int,
                      digest_channel, digest_time, quiet_until date, show_low_fit bool)
firms                (id, name, domains[], ats_type, careers_url)
firm_rules           (firm_id, cycle, max_apps_per_candidate int null, notes, source_url, verified_at)
sources              (id, kind: ats_api|registry|page|community_list|scholarship|user_submitted,
                      config jsonb, firm_id null, active bool, last_run_at, last_status)
programs             (id, firm_id, title, program_type, track, locations[], class_years[],
                      grad_window jsonb, eligibility_groups[], work_auth_rule, opens_at, closes_at,
                      rolling bool, apply_url, ats_type, requisition_id, comp, source_id,
                      extracted_at, confidence numeric, found_first bool, status: draft|live|closed)
program_cycles       (program_key, cycle, opened_at, closed_at)   -- for forecasts
qa_items             (id, program_id, reason, diff jsonb, status, reviewed_by, reviewed_at)
matches              (id, user_id, program_id, fit int, reason text, hidden bool, created_at)
answer_bank          (id, user_id, question_text, question_hash, answer_text, firm_id null,
                      approved_at, source: drafted|edited|written)
applications         (id, user_id, program_id, status enum, autopilot_level_used, resume_id,
                      submitted_at, confirmation jsonb, needs_you_reason, cap_slot bool)
application_answers  (id, application_id, question, answer, fact_check jsonb, lint jsonb, edited bool)
application_events   (id, application_id, kind, payload jsonb, screenshot_path, created_at)
runs                 (id, user_id, started_at, finished_at, summary jsonb, cost_cents int)
digests              (id, user_id, sent_at, channel, payload jsonb)
inbound_emails       (id, user_id, received_at, from, subject, classification, application_id null,
                      raw_path)                                    -- raw stored 90 days
plans                (code, name, price_cents, season_months, features jsonb)
passes               (id, user_id, plan_code, starts_at, ends_at, stripe_payment_id, sponsor_id null,
                      refunded_at)
sponsors             (id, name, kind: club|program|career_center, contact_email, seats_bought,
                      seats_used, code)
referrals            (id, referrer_id, code, referred_user_id, source: creator|ambassador|friend,
                      utm jsonb)
audit_log            (id, actor, action, target, payload jsonb, created_at)
kill_switches        (scope: global|ats|firm|user, key, enabled, set_by, set_at)
```

Storage buckets: `resumes` (private), `screenshots` (private, 1-year retention), `inbound` (private, 90-day retention). Sensitive columns (eligibility, work authorization, phone) are encrypted at rest with Supabase Vault/pgsodium and never sent to analytics.

## 5. ATS adapters (`packages/ats`)

Interface:
```ts
interface AtsAdapter {
  detect(url: string, html: string): boolean;
  open(session: BrowserSession, applyUrl: string): Promise<void>;
  readForm(session): Promise<FormSchema>;          // fields, types, required, options, custom questions
  fill(session, plan: FillPlan): Promise<FillResult>;
  screenshot(session): Promise<string[]>;
  submit(session): Promise<SubmitResult>;           // only called by the submit job after all checks
  readConfirmation(session): Promise<Confirmation | null>;
  blockers(session): Promise<Blocker[]>;            // account wall, captcha, assessment, login
}
```
- M1: Greenhouse, Lever, Ashby (consistent public apply forms with no account).
- Phase 7+: Workday (account required, so assisted mode), iCIMS, SmartRecruiters, Taleo, SuccessFactors.
- Every adapter ships with recorded HTML fixtures and a mock-ats twin. Fixture tests run in CI.
- Unknown field types fall back to the LLM form-reader, which maps fields to profile keys with a confidence. Anything under 0.9 is queued for the student.

## 6. Limits and rate control (defaults in `packages/core/config/limits.ts`)

- Per student: 15 submissions per run, 1 per firm per run, 40 per week.
- Per ATS domain (global): max concurrent sessions 3, at least 20 seconds between submissions to the same employer board.
- LLM cost cap per student per run: alert at $0.50, hard stop at $1.50 (tune after M1).
- Browser minutes per student per month: alert at 120.

## 7. Environments

`local` (Supabase CLI, mock-ats, no real submissions ever), `staging` (real ATS reads, submissions disabled by the global kill switch), `production`. Auto-submit in production starts disabled and is turned on per user by an admin during M1.
