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
| `GOOGLE_CLIENT_ID` | `984863570193-cfgbb8dbhkam75ck76gqp0b8th4v5hfq.apps.googleusercontent.com` |
| `VOYAGE_API_KEY` | your `pa-...` key from step 1 |
| `VOYAGE_CENTS_PER_MTOK` | the voyage-4-lite price in cents per million tokens (for example `2` for $0.02) |

Optional, with their defaults: `VOYAGE_MODEL` (`voyage-4-lite`), `USER_MONTHLY_BUDGET_CENTS` (`100`, which is $1
per student per month), `GLOBAL_MONTHLY_BUDGET_CENTS` (`2000`, which is $20 for everyone; when it is reached,
indexing pauses for everyone).

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to the function automatically.

## 4. Database tables

**SQL Editor** > **New query**. Paste all of `supabase/migrations/0001_init.sql` and click **Run**. It should
say "Success. No rows returned". **Table Editor** should then list users, sources, documents,
document_chunks and events.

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

`--no-verify-jwt` is needed because the function checks Google sign-in itself; Supabase's own check
expects a Supabase login, which Compound does not use.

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
