// Prints which integrations are configured and what still runs in local/simulated mode.
const groups: Array<[string, string[], string]> = [
  ["Database", ["DATABASE_URL"], "required"],
  ["Secrets", ["SESSION_SECRET", "ENCRYPTION_KEY"], "required"],
  ["Supabase Storage", ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"], "files stored in Postgres instead"],
  ["Anthropic", ["ANTHROPIC_API_KEY"], "offline deterministic model (drafts are template-based)"],
  ["Browserbase", ["BROWSERBASE_API_KEY", "BROWSERBASE_PROJECT_ID"], "local Chromium"],
  ["Resend", ["RESEND_API_KEY", "EMAIL_FROM"], "emails printed to the log"],
  ["Mailing address", ["POSTAL_ADDRESS"], "emails show only \"Plug, Berkeley, CA\" (set a real one before emailing anyone but yourself)"],
  ["Inbound email", ["INBOUND_WEBHOOK_SECRET"], "status-email forwarding disabled"],
  ["Twilio", ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"], "SMS printed to the log"],
  ["Stripe", ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"], "simulated checkout (local only)"],
  ["PostHog", ["NEXT_PUBLIC_POSTHOG_KEY"], "analytics off"],
];
let missingRequired = false;
for (const [name, keys, fallback] of groups) {
  const missing = keys.filter((k) => !process.env[k]);
  const ok = missing.length === 0;
  if (!ok && fallback === "required") missingRequired = true;
  console.log(`${ok ? "ok  " : fallback === "required" ? "MISSING" : "--  "} ${name.padEnd(18)} ${ok ? "" : `(${missing.join(", ")}) -> ${fallback}`}`);
}
console.log(`\nPLUG_ENV=${process.env.PLUG_ENV ?? "local"}  auto-submit global=${process.env.AUTO_SUBMIT_GLOBAL_ENABLED}  real submissions=${process.env.PLUG_ENV === "production" && process.env.ALLOW_REAL_SUBMISSIONS === "true"}`);
process.exit(missingRequired ? 1 : 0);
