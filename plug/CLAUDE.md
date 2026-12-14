# Plug: build brief for Claude Code

Plug is an AI career companion for college students. A student gives it their resume, their goals and a few writing samples once. From then on, Plug searches for every internship, early insight program, diversity program, fellowship, case competition and scholarship the student qualifies for. It drafts and fills each application in the student's own voice, submits the ones the student has allowed it to submit, and tracks all of it. The student gets a daily update.

The founder is Ashraf Kuzbari, a freshman at UC Berkeley. The first users are Berkeley underclassmen recruiting for finance, consulting and tech, and Ashraf himself is user zero. The first milestone is that Ashraf can run Plug on his own recruiting before anyone else touches it.

## Read these before writing code

| file | what it covers |
|---|---|
| `docs/01-product-spec.md` | What Plug does, screen by screen, and every feature with its rules |
| `docs/02-architecture-and-data.md` | Stack, services, data model, pipelines, jobs |
| `docs/03-build-plan.md` | Phases, tickets and acceptance criteria, in build order |
| `docs/04-humanizer.md` | The voice and humanizer system for drafted answers |
| `docs/05-brand-and-ui.md` | Name, logo, colors, type, voice, UI rules |
| `docs/06-growth-and-monetization.md` | Pricing, paywall, Instagram comment-to-DM funnel, referrals, analytics |
| `docs/07-safety-legal-privacy.md` | Hard rules the agent must never break, privacy, data handling |
| `docs/08-open-questions.md` | Decisions still open, with the default to use until Ashraf decides |
| `docs/research/` | Background: the founder-pack business plan, competitor research, the AI-writing pattern catalog |
| `brand/` | Logo SVGs and design tokens |
| `tools/check_tells.py` | Ashraf's AI-tell scanner; port its rules into the humanizer linter |

## How to work on this repo

- Start in plan mode for each phase in `docs/03-build-plan.md`. Write the plan, then build the tickets in order. Don't start a phase until the previous phase's acceptance criteria pass.
- Every feature ships with tests. Browser automation and ATS adapters are tested against recorded HTML fixtures and the local mock ATS server (`apps/mock-ats`). Never submit a real application from a test, a script or CI.
- The hard rules in `docs/07-safety-legal-privacy.md` override any ticket. If a ticket seems to require breaking one, stop and write the conflict into `docs/08-open-questions.md`.
- Model IDs, prices and API shapes change. Check current docs for Anthropic, Supabase, Stripe, Resend and each ATS before you write an integration, and keep model IDs in config (`packages/core/src/config/models.ts`), never inline.
- Keep secrets in environment variables (see `.env.example`). Never commit keys, resumes, transcripts or real student data. Seed data is synthetic.
- Write user-facing copy in the Plug voice (`docs/05-brand-and-ui.md`). No em dashes in product copy.

## Commands (target)

```
pnpm i
pnpm dev            # web + worker + mock ATS
pnpm test           # unit + adapter fixture tests
pnpm test:e2e       # Playwright against web and mock ATS
pnpm db:migrate     # apply migrations to the local Supabase
pnpm db:seed        # synthetic users, programs, sources
pnpm lint && pnpm typecheck
```

## Definition of done for the self-test milestone (M1)

Ashraf can sign up with his berkeley.edu email, upload his resume, finish onboarding in under 10 minutes and pick an autopilot level. Plug then runs on its schedule, finds real programs he is eligible for and drafts answers that pass the humanizer linter. It fills Greenhouse, Lever and Ashby applications in a cloud browser and submits only what his autopilot level allows. Each submission is stored with screenshots, his tracker updates, and a daily digest email arrives at 7:30am Pacific. Details are in `docs/03-build-plan.md`.
