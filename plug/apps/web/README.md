# @plug/web

The Next.js 15 (App Router) app: marketing site, onboarding, the student app (queue, feed, tracker, settings, voice, billing), the admin console, and the HTTP endpoints (Stripe webhook, inbound email, calendar feed, exports).

```bash
pnpm --filter @plug/web dev        # http://localhost:3000, reads the repo-root .env
pnpm --filter @plug/web build      # typecheck (scripts/typecheck.mjs) + next build
npx vitest run apps/web            # unit tests in lib/**/*.test.ts
npx playwright test --trace off    # e2e in /e2e against the local dev server
```

## Auth: deviation from docs/02

docs/02 names Supabase Auth. This app runs its own magic-link sign-in instead, so local and production behave the same with nothing but Postgres:

- Email must be `.edu` and on `ALLOWED_EMAIL_DOMAINS` (subdomains count), unless `ALLOW_ANY_EDU=true`.
- New accounts must tick "I'm 18 or older"; the consent is recorded in `consents`.
- A 32-byte random token is emailed. Only its sha256 goes in `auth_tokens`. It expires after 15 minutes and is consumed with one atomic `update ... where used_at is null and expires_at > now()`, so it works once.
- Requests are rate limited per email (5 per 15 minutes) and per IP (20 per 15 minutes), counted from `auth_tokens`.
- A session is an HS256 JWT (jose, `SESSION_SECRET`, 30 days) in an httpOnly, SameSite=Lax cookie, Secure on https. Every request rechecks the user row (deleted accounts are signed out; role comes from the DB).
- Admins are the emails in `ADMIN_EMAILS`, promoted on sign-in; admin pages also check `users.role` from the DB.
- Student data is read through `withUser(userId, ...)`, which sets the RLS claims Postgres policies expect, exactly as a Supabase JWT would. Only admin pages (after the role check) and system writes use the service connection `getDb()`.
- First-touch attribution (UTMs, `?ref=`, `/ig/<creator>`) is kept in a cookie by `middleware.ts` and written to `referrals` at signup.

Dev only: `GET /api/dev/last-link?email=` returns the latest unused link and `POST /api/dev/demo-application?email=` creates a synthetic application with a screenshot. Both return 404 unless `PLUG_ENV=local`.

## Without keys

- **Stripe**: with no `STRIPE_SECRET_KEY` and `PLUG_ENV=local`, /billing runs a simulated checkout that grants the pass directly. Elsewhere, checkout is disabled.
- **Email (Resend)**: magic links and notices are logged to the server console; locally the link is also stored on the token row for the dev route.
- **PostHog**: off without `NEXT_PUBLIC_POSTHOG_KEY`. Every payload goes through `lib/analytics-sanitize.ts`, which drops eligibility, EEO, work authorization, phone, email and free text.
- **Jobs (pg-boss)**: enqueue failures are swallowed locally only, so the UI works without the worker.
- **Resume parsing and voice**: uses `@plug/humanizer` when present; otherwise `lib/resume-fallback.ts` and `lib/voice-fallback.ts`.

## Typecheck

`next build` runs with `typescript.ignoreBuildErrors` because the app transpiles sibling packages whose own type errors would otherwise fail the web build. `scripts/typecheck.mjs` runs the compiler over the same tsconfig and fails on any error in `apps/web` or `packages/ui`, and prints sibling-package errors as warnings.
