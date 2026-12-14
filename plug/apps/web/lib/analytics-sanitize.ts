/**
 * Analytics payload hygiene. Eligibility, work authorization, phone and email never leave the server
 * in an analytics event, whatever the caller passes in.
 */
import { redact } from "@plug/core/util";

export const EVENTS = [
  "signup_started", "email_verified", "onboarding_step_completed", "resume_parsed", "autopilot_level_set", "match_viewed",
  "draft_created", "draft_edited", "application_queued", "application_submitted", "needs_you_resolved", "digest_opened",
  "checkout_started", "checkout_completed", "refund_requested", "referral_redeemed",
] as const;
export type AnalyticsEvent = (typeof EVENTS)[number];

const BLOCKED = /^(email|e_mail|phone|tel|mobile|name|first_?name|last_?name|address|gpa|eligibility|eeo|gender|race|race_?ethnicity|ethnicity|veteran|disability|lgbtq|first_?gen|low_?income|pell|work_?auth|work_?authorization|visa|visa_?type|sponsorship|needs_?sponsorship.*|citizenship|resume|answer|answers|text)$/i;
const ALLOWED_VALUE = (v: unknown) => typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 80);

export function sanitizeProps(props: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!props) return out;
  for (const [k, v] of Object.entries(props)) {
    if (BLOCKED.test(k)) continue;
    if (!ALLOWED_VALUE(v)) continue;
    const clean = redact(v);
    if (typeof clean === "string" && /\[(email|phone)\]/.test(clean)) continue;
    out[k] = clean as string | number | boolean;
  }
  return out;
}

export function isKnownEvent(name: string): name is AnalyticsEvent {
  return (EVENTS as readonly string[]).includes(name);
}
