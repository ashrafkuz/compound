# Plug

Your plug for internships. Plug finds every program a student qualifies for, drafts and fills the
applications in their own voice, sends what their autopilot level allows, and tracks all of it.

The build brief is in `CLAUDE.md` and `docs/`. How the packages fit together is in `CONTRACTS.md`.

## Run it locally

You need Node 22, pnpm 10 and Postgres 16 (any local Postgres on port 54322 works, or change `DATABASE_URL`).

```bash
pnpm i
```

```bash
cp .env.example .env
```

Fill in `SESSION_SECRET` and `ENCRYPTION_KEY` in `.env` (the file says how to generate them), then:

```bash
pnpm db:reset
```

```bash
pnpm dev
```

That starts the web app on http://localhost:3000, the worker, and the mock ATS on http://localhost:4100.
Sign in with any synthetic `@berkeley.edu` address; with no email provider set, the magic link is printed in
the web server log (and `GET /api/dev/last-link?email=...` returns it locally).

No API keys are needed locally. Without them Plug uses an offline drafting model, local Chromium,
logged emails and a simulated checkout. `npx tsx --env-file=.env scripts/check-env.ts` shows what's configured.

## Tests

```bash
pnpm test          # unit, fixture, database (RLS) and worker tests, incl. a full run against the mock ATS
pnpm test:tells    # the Python check_tells.py vs the TypeScript linter, on a fixed corpus
pnpm test:e2e      # Playwright: signup, onboarding under 10 minutes, privacy checks, admin
pnpm lint && pnpm typecheck
```

CI runs all of it (`.github/workflows/plug-ci.yml`). Nothing in tests can reach a real ATS: submits are refused
for any host but the mock unless `PLUG_ENV=production` and `ALLOW_REAL_SUBMISSIONS=true`.

## Going live (what needs an account in your name)

Do these in order. Each step says which env vars it produces.

1. **Supabase**: create a new project named `plug` (don't reuse the Compound project; its tables overlap).
   Copy the pooled connection string, the project URL and the service role key into `DATABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, then run
   `npx tsx --env-file=.env scripts/provision-supabase.ts` (migrations, plans, private storage buckets).
2. **Anthropic**: an API key in `ANTHROPIC_API_KEY`. Model IDs are in `packages/core/src/config/models.ts`.
3. **Resend**: verify the sending domain, set `RESEND_API_KEY` and `EMAIL_FROM`. For status emails, point
   inbound mail for `INBOUND_EMAIL_DOMAIN` at `https://<app>/api/inbound?token=<INBOUND_WEBHOOK_SECRET>`.
4. **Browserbase**: `BROWSERBASE_API_KEY`, `BROWSERBASE_PROJECT_ID` (otherwise the worker uses its own Chromium).
5. **Stripe**: `STRIPE_SECRET_KEY`, and a webhook to `https://<app>/api/stripe/webhook` for
   `checkout.session.completed` giving `STRIPE_WEBHOOK_SECRET`. No products to create: prices come from
   `packages/core/src/config/plans.ts`.
6. Optional: Twilio (SMS), PostHog, Sentry.
7. **Deploy**: the web app to Vercel (root `plug/apps/web`, all env vars above, `PLUG_ENV=production`);
   the worker to Fly.io with `deploy/fly.worker.toml` and `deploy/worker.Dockerfile` (same env vars).
8. **Turn on auto-submit carefully**: keep `ALLOW_REAL_SUBMISSIONS=false` until each ATS adapter has been checked
   read-only against a live form (see `packages/ats/test/fixtures/README.md`) and its terms reviewed
   (docs/08 #8). Then set it to `true` and `AUTO_SUBMIT_GLOBAL_ENABLED=true`, and enable auto-submit for your
   own account only in Admin > Users. Every kill switch is in Admin > Switches.
9. Seed the real catalog: run `pnpm --filter @plug/sources refresh` once, then clear the QA queue in Admin > Catalog.

## Layout

```
apps/web        Next.js app: marketing, onboarding, queue, feed, tracker, settings, billing, admin
apps/worker     pg-boss jobs: catalog refresh, student runs, submit, digest, inbound email, retention
apps/mock-ats   fake Greenhouse, Lever and Ashby forms and listing APIs for tests
packages/core   types, config (models, limits, plans), eligibility filters, autopilot checks, LLM client
packages/db     schema, migrations with row-level security, storage, seed
packages/humanizer  voice profile, drafting, fact checker, linter (port of tools/check_tells.py), evals
packages/ats    browser sessions, ATS adapters, fill plans, submit guard
packages/sources    catalog connectors, classification, registry, refresh, forecasts
packages/email  React Email templates, Resend and Twilio senders
packages/ui     brand tokens and components
```
