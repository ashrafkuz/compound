// Compound API (Supabase Edge Function). Routes are in _shared/router.ts.
// Secrets come from the function's environment; none of them ever reach the extension.
import { createClient } from '@supabase/supabase-js';
import { VoyageEmbedder } from '../_shared/ai.ts';
import { AnthropicChat } from '../_shared/chat.ts';
import { importTokenKey } from '../_shared/crypto.ts';
import { SupabaseStore } from '../_shared/db.ts';
import { AccessTokens } from '../_shared/oauth.ts';
import { handle } from '../_shared/router.ts';

function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (v === undefined) throw new Error(`Missing environment variable ${name}`);
  return v;
}

const store = new SupabaseStore(
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } }),
);
const embedder = new VoyageEmbedder({
  apiKey: env('VOYAGE_API_KEY'),
  model: env('VOYAGE_MODEL', 'voyage-4-lite'),
  centsPerMillionTokens: Number(env('VOYAGE_CENTS_PER_MTOK', '2')),
});
const budget = {
  userMonthlyCents: Number(env('USER_MONTHLY_BUDGET_CENTS', '100')),
  globalMonthlyCents: Number(env('GLOBAL_MONTHLY_BUDGET_CENTS', '2000')),
  userDailyChecks: Number(env('USER_DAILY_CHECKS', '60')),
  userDailyProjects: Number(env('USER_DAILY_PROJECTS', '10')),
  userDailyDrafts: Number(env('USER_DAILY_DRAFTS', '5')),
};
const chat = new AnthropicChat(env('ANTHROPIC_API_KEY'));
const oauth = {
  clientId: env('GOOGLE_WEB_CLIENT_ID'),
  clientSecret: env('GOOGLE_WEB_CLIENT_SECRET'),
  extensionId: env('EXTENSION_ID', 'bjaglgnbdhehinkophjalcihimeofann'),
};
const tokenKey = await importTokenKey(env('TOKEN_ENCRYPTION_KEY'));
const tokens = new AccessTokens(oauth, store, tokenKey);

Deno.serve((req) => handle(req, { store, embedder, budget, chat, oauth, tokenKey, tokens }));
