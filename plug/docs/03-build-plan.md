# 03. Build plan

Build in this order. Each phase ends with acceptance criteria; don't start the next phase until they pass. M1 (Ashraf runs Plug on himself) is reached at the end of phase 5. Public launch needs phases 6 and 7.

## Phase 0. Foundation
1. Monorepo scaffold (layout in docs/02), TypeScript strict, ESLint, Prettier, Vitest, Playwright, GitHub Actions CI (lint, typecheck, unit, fixture tests).
2. Supabase project via the CLI; Drizzle schema for every table in docs/02; RLS policies; seed script with 5 synthetic students, 20 firms, 60 programs.
3. Brand tokens from `brand/tokens.css` into `packages/ui`; Plus Jakarta Sans and Inter via `next/font`; logo components from `brand/*.svg`.
4. Auth: magic link restricted to .edu emails (allowlist of domains configurable; berkeley.edu first). Admin role flag.
5. `apps/mock-ats` serving fake Greenhouse, Lever and Ashby apply pages, including custom questions, file upload, EEO blocks and a confirmation page.

**Accept:** CI is green; a synthetic student can sign in locally; RLS tests prove a student can't read another student's rows; mock-ats pages render.

## Phase 1. Onboarding and profile
1. Resume upload to Storage; LLM parse into `resumes.parsed`; an edit screen for the parsed result.
2. Intake steps 2 to 5 (product spec, section 4), each skippable except work authorization before any submission.
3. Writing samples upload/paste, and the voice interview.
4. Settings: autopilot level, frequency, digest channel and time, limits, quiet mode, excluded and priority firms.
5. Profile completeness meter and "what Plug still needs" prompts.

**Accept:** onboarding takes under 10 minutes for a test user; a parsed resume round-trips without losing fields on 10 sample resumes (synthetic); eligibility fields are encrypted and missing from analytics payloads.

## Phase 2. Catalog and discovery
1. `packages/sources` connectors: Greenhouse, Lever, Ashby and SmartRecruiters listing APIs; Workday listing JSON (read-only); a generic page extractor (fetch, readability, LLM extraction to the program schema with confidence).
2. Early-programs registry: an admin UI to add and edit programs with last cycle's dates, plus a CSV import. Seed it with every early insight, sophomore and diversity program from the founder's research (docs/research) as drafts for admin review.
3. Community-list connector for coverage checks and `found_first`.
4. Daily refresh job with politeness rules, diffing and `program_cycles` history.
5. Admin QA queue and source-health dashboard.
6. Forecast logic: predicted open window from past cycles.

**Accept:** a nightly refresh against at least 100 real firms finishes in under 30 minutes with under 2% source errors; QA queue works end to end; forecasts show for programs with at least one past cycle.

## Phase 3. Matching, feed, tracker, digest
1. Hard filters (deterministic, unit-tested against a matrix of class years, auth statuses and eligibility groups).
2. LLM fit score + one-line reason; caching so unchanged pairs aren't re-scored.
3. Feed screen: matches grouped by "opens soon", "open now", "closing this week"; filters; "found first" badge.
4. Tracker: Kanban + table + timeline; CSV export; .ics feed per student (signed URL).
5. Digest email (React Email) and scheduler by student time zone; SMS opt-in via Twilio.

**Accept:** for 5 synthetic profiles, matching returns no ineligible programs (test fixtures); the digest renders in Gmail and Apple Mail; the .ics feed subscribes in Google Calendar.

## Phase 4. Humanizer and drafting (docs/04)
1. Voice profile builder from writing samples and the interview.
2. Drafting pipeline: question classification → answer bank lookup → evidence selection from the resume and intake → draft → humanize pass → fact check → lint → final.
3. Linter: port `tools/check_tells.py` to TypeScript (`packages/humanizer/lint.ts`), plus the product rules in docs/04 section 6. Keep the Python script as a CI cross-check on a test corpus.
4. Fact checker: claim extraction and evidence matching; unsupported claims block auto-submit.
5. Review UI for answers: inline edit, regenerate with an instruction, save to the answer bank.
6. An eval set: 40 common application questions × 5 synthetic students, scored for lint flags, fact-check failures and a blind "sounds like the student" rating against the writing samples.

**Accept:** 0 hard lint flags and 0 unsupported claims on the eval set; average draft under 25 seconds; voice-match rating noticeably better than a no-voice baseline in a blind comparison by the founder.

## Phase 5. Application engine (M1)
1. Browser session service (Browserbase first, local Chromium fallback), session recording on.
2. ATS adapters for Greenhouse, Lever and Ashby with fixture tests and mock-ats e2e tests.
3. LLM form-reader fallback for unknown fields (confidence-gated).
4. Fill → screenshot → checks → submit/queue flow with the autopilot levels, cap guard, duplicate guard, advisory locks and kill switches.
5. Review queue UI (swipe cards on mobile).
6. Confirmation capture (page and/or email) and `application_events`.
7. Blocker handling: account walls, CAPTCHAs and assessments become "Needs you" with a deep link.
8. Admin: submission audit with screenshots and recordings; per-ATS and per-firm kill switches.

**Accept (M1):** Ashraf's own account, in production with auto-submit enabled only for him, runs for 7 days:
- at least 30 real matches he agrees are relevant, with no ineligible ones
- at least 10 real applications submitted through Greenhouse, Lever or Ashby, each with screenshots and captured confirmation
- 0 duplicate submissions; 0 auto-submits to capped firms
- his digest arrives every day; his tracker matches reality
- he edits fewer than 1 in 4 drafted answers before approving

## Phase 6. Plans, payments, sponsors
1. Plans from config (Free, Season Pass $19, Year Pass $34); entitlements enforced server-side.
2. Stripe Checkout one-time payments; webhook to `passes`; receipts; refunds from admin (the guarantee).
3. Sponsor codes: admin creates a sponsor with N seats; redemption page; seat counts.
4. Founding cohort: first 200 signups before Feb 15, 2027 get the spring pass free (a configurable promo).

**Accept:** paid, sponsored and free paths work in Stripe test mode; entitlements can't be bypassed from the client.

## Phase 7. Growth surfaces (docs/06)
1. Marketing site: landing page, how it works, pricing, privacy, FAQ, signup with UTM capture.
2. Instagram funnel: `/ig/[creator]` landing pages, keyword PLUG; ManyChat (or another Meta-approved comment-to-DM tool) sends the link; UTMs and creator codes are stored on `referrals`.
3. Referral program: each student gets a link; both sides get 7 extra Season Pass days when the friend activates (configurable).
4. Ambassador codes for clubs.
5. PostHog funnels and the weekly metrics in docs/06.

**Accept:** a test click from an Instagram DM link lands, signs up and shows up in PostHog attributed to the right creator.

## Phase 8. Status tracking and the extension
1. Forwarding alias per student; inbound webhook; classifier; matching to applications; unplaced tray.
2. Browser extension (MV3): reads the student's profile and the drafted answers for the current page, fills fields on portals the server can't do (Workday, iCIMS and the rest), and leaves the submit click to the student. Same humanizer and fact rules.

**Accept:** 20 synthetic status emails are classified correctly ≥ 95%; the extension fills a Workday demo form in the mock-ats.

## Phase 9. Hardening before public launch
Security review (RLS, storage policies, signed URLs, secrets), data export and one-click delete, rate limits, retention jobs, load test (500 students, one nightly cycle), cost dashboard, runbooks for incidents (wrong data sent, mass failure on one ATS, a firm complaint).

**Accept:** delete-my-data removes every row and file for a user within 24 hours (test proves it); a 500-student simulated night finishes within the window and the budget.

## Later backlog (not scheduled)
Tailored resume variants; interview prep (question banks per firm, mock interviews); a Google Sheets two-way sync; Gmail read-only OAuth for status tracking; more campuses with campus-specific programs; full-time recruiting mode; a native iOS app; employer-side sponsored listings (only with clear labeling).
