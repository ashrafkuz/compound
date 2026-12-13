# Backend setup (Supabase and Voyage AI)

Milestone 2 needs a small backend: a Postgres database with pgvector and one Edge Function called
`api`. Both run on Supabase's free tier. Embeddings come from Voyage AI. Allow about 20 minutes.

Nothing here costs money unless you add a payment method. Voyage's free allowance covers the trial
at the sizes below. Check its current pricing page before you rely on that.

## 1. Voyage AI (embeddings)

1. Go to https://dashboard.voyageai.com and sign up with your personal Gmail.
2. **API keys** > **Create new secret key**. Name it `compound`. Copy the key, which starts with `pa-`.
   Keep it somewhere private for step 3 below. **Never paste it into chat, the repo or the extension.**
3. Look in the dashboard settings for a data or training option, and turn off any use of your data for
   training. Note what it says; we record this in the privacy notes (spec section 13).
4. On Voyage's pricing page, note the price of `voyage-4-lite` per million tokens and its free allowance.

## 2. Supabase project

1. Go to https://supabase.com, sign in with GitHub or your personal Gmail, and click **New project**.
2. Name: `compound`. Database password: click **Generate**, and save it in your password manager.
   Region: **West US** (closest to Berkeley). Plan: **Free**. Click **Create new project**.
3. Wait about two minutes until the project is ready.
4. **Project Settings** > **General**: copy the **Project ID** (20 letters, for example
   `abcdefghijklmnopqrst`). The API URL for the extension is then
   `https://<project-id>.supabase.co/functions/v1/api`.

## 3. Secrets for the function

**Edge Functions** > **Secrets** (or **Project Settings** > **Edge Functions**) > **Add new secret**:

| Name | Value |
|---|---|
| `GOOGLE_WEB_CLIENT_ID` | the **Web application** client ID from `docs/google-setup.md` step 4 |
| `GOOGLE_WEB_CLIENT_SECRET` | that client's secret (never in chat, the repo or the extension) |
| `TOKEN_ENCRYPTION_KEY` | 32 random bytes in base64, used to encrypt stored Google refresh tokens. Make one with `openssl rand -base64 32`. If it changes, every linked account has to reconnect. |
| `VOYAGE_API_KEY` | your `pa-...` key from step 1 |
| `VOYAGE_CENTS_PER_MTOK` | the voyage-4-lite price in cents per million tokens (for example `2` for $0.02) |
| `ANTHROPIC_API_KEY` | an Anthropic API key from platform.claude.com > **API keys**, for matching (Haiku 5.5 judges, Sonnet 5.5 confirms). Anthropic does not train on API inputs or outputs. |

Optional, with their defaults: `EXTENSION_ID` (`bjaglgnbdhehinkophjalcihimeofann`, the only extension whose
sign-in redirect is accepted), `VOYAGE_MODEL` (`voyage-4-lite`), `USER_MONTHLY_BUDGET_CENTS` (`100`, which is $1
per student per month), `GLOBAL_MONTHLY_BUDGET_CENTS` (`2000`, which is $20 for everyone; when it is reached,
indexing pauses for everyone), `USER_DAILY_CHECKS` (`60`, open-doc checks per student per day), `USER_DAILY_PROJECTS` (`10`, new
projects and analyses per student per day).

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to the function automatically.

## 4. Database tables

**SQL Editor** > **New query**. Run each file in `supabase/migrations/` in order (`0001_init.sql`,
`0002_smaller_embeddings.sql`, `0003_accounts.sql`, `0004_doc_checks.sql`, `0005_notifications.sql`, `0006_projects.sql`, `0007_pages.sql`): paste it, click **Run**, and expect "Success. No rows
returned". **Table Editor** should then list users, google_accounts, sessions, sources, documents,
document_chunks, events, doc_snapshots and matches. `doc_snapshots` holds only paragraph hashes and word
counts of the open doc, never its text.

`0005_notifications.sql` adds `matches.notified_at` (when a match was shown as a card; it drives the
one-per-doc-per-hour and three-per-day limits) and the view `weekly_user_stats`. Settings (pause, quiet
mode, excluded folders) live in the existing `users.paused` and `users.settings` columns.

`0006_projects.sql` adds Phase 2: `projects` (the brief's text is stored here so requirements can be
re-extracted; delete the project and it goes), `requirements` (with an embedding), `recommendations` (one
per requirement: reuse, adapt or new, with the checks, transfer map, steps and effort estimate),
`feedback` (every accept, reject and undo), `effort_records`, `brief_checks` (which open docs were already
checked for being a brief) and `project_docs` (which working doc belongs to which project). Every table
cascades from `users`, so **delete all data** still removes everything. It also recreates
`weekly_user_stats` with four more columns: briefs_detected, projects_created, recommendations_accepted and
recommendations_rejected.

`0007_pages.sql` lets Compound check pages on other sites (Canvas, Word on the web, Notion, Overleaf, sites
the student adds). A page is named by `page_` and 40 hex characters of a hash of its address; the address
isn't stored. Pages reuse `doc_snapshots`, `matches` and `brief_checks` under that key, so
`doc_snapshots.account_sub` becomes nullable (a page isn't read through a Google account), and
`projects.brief_kind` allows `'page'` (a project started from a Canvas assignment's text).

## 5. Deploy the function

From a terminal on a computer with Node.js, in the repository folder:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref <project-id>
```

```bash
npx supabase functions deploy api --no-verify-jwt
```

`--no-verify-jwt` is needed because the function checks Compound's own session tokens; Supabase's own
check expects a Supabase login, which Compound does not use.

## 6. Build the extension against it

```bash
echo "COMPOUND_API_URL=https://<project-id>.supabase.co/functions/v1/api" >> extension/.env
```

```bash
npm run build
```

Reload Compound at `chrome://extensions`. Within a minute the popup shows "Looking through your Drive",
then "Indexed X of Y files".

## Checking it works

- **Table Editor** > **documents**: one row per file, with status `indexed`, `empty`, `skipped` or `failed`.
  The `error` column gives a short reason for each failure, never file text.
- **Table Editor** > **events**: one `indexed_file` row per embedded file, with `ai_cost_cents`.
- **Edge Functions** > **api** > **Logs**: request errors only. Document text is never logged.
- **Trial numbers**: **SQL Editor** > `select * from weekly_user_stats order by week desc, owner;`. One row
  per student per week: installed, connected, indexed_files, check_runs, candidates_found,
  notifications_shown, opened, not_useful, dismissed, paused and ai_cost_cents. Only the service role (and
  you, in the dashboard) can read it; the extension and anonymous callers can't.
- **Events logged**: `installed` (once, after the first connect), `connected`, `indexed_file`, `check_run`,
  `candidate_found`, `notification_shown`, `notification_held` (with the rule that held it), `opened`,
  `not_useful`, `dismissed`, `paused` / `resumed`, `settings_changed`, plus `ai_call` rows carrying
  `ai_cost_cents`. Props hold counts, scores, file names in verdict summaries and IDs, never document text.
- **Phase 2 events**: `brief_detected`, `brief_declined`, `brief_dismissed`, `project_created`,
  `project_analysis`, `requirement_classified`, `recommendation_accepted`, `recommendation_rejected` and
  `recommendation_undone`.

## Phase 2: projects

Decisions taken for this phase:

- **No separate web app.** The "web app" is a full-page extension page, `projects.html`, with hash routes
  (`#/projects`, `#/projects/new`, `#/projects/<id>`, `#/projects/<id>/compare/<rec>`). It uses the same
  sign-in as the side panel, so there is nothing else to host. The side panel gets a compact **project** tab.
- **Models.** Haiku 5.5 detects briefs, extracts requirements and shortlists past work for each requirement.
  Sonnet 5.5 verifies every reuse or adapt before it is shown. Output that fails validation is retried once;
  if it fails again nothing is shown (extraction returns an error the page explains).
- **Costs** go through the same per-student and global monthly budgets, plus `USER_DAILY_PROJECTS`.

Routes (all need a Compound session): `GET/POST /projects`, `GET/POST/DELETE /projects/:id`,
`POST /projects/:id/extract`, `/requirements`, `/analyze`, `/finish`, `POST /projects/:id/docs`,
`DELETE /projects/:id/docs/:docId`, `POST/DELETE /requirements/:id`, `POST /requirements/:id/classify`,
`POST /recommendations/:id/decision`, `POST /recommendations/:id/checklist`, `GET /doc-project?docId=`,
`POST /briefs/status`. Uploads (PDF, Word, text, Markdown, up to 10 MB) are sent as base64 JSON; only the
extracted text is kept, never the file.

Known gaps:

- **No asset extraction.** Past work is matched at the level of indexed passages (chunks), not separate
  "assets" such as a single chart or table pulled out of a file.
- **Checkpoints are not built.** There are no deadline reminders or mid-project check-ins.
- **The cross-requirement insight is rule-based**: it only says when one past file backs two or more
  requirements. It does not write the free-form insights in the spec.
- **Re-running the analysis replaces earlier decisions** on that project.
- **Upload size.** A 10 MB file is about 13.4 MB as base64; Supabase's request limit may cut that lower.

