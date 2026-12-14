/**
 * Server-side entitlements. Pure core (entitlementsFor) plus a DB loader. Every gated action calls
 * assertEntitled on the server; the client only ever sees the result.
 */
import { PLANS, PROMOS, planFor, type Plan, type PlanFeatures } from "@plug/core";

export interface PassLike {
  planCode: string;
  startsAt: string;
  endsAt: string;
  refundedAt?: string | null;
  promo?: string | null;
}

export interface Entitlements {
  plan: Plan;
  paid: boolean;
  passEndsAt: string | null;
  promo: string | null;
  features: PlanFeatures;
  draftsUsed: number;
  draftsRemaining: number | null; // null = unlimited
  foundingEligible: boolean;
}

export type Gate = "autopilot_level" | "run_frequency" | "sms" | "calendar_feed" | "exports" | "drafting";

export class EntitlementError extends Error {
  constructor(public gate: Gate, message: string) {
    super(message);
  }
}

/** Seasons are 4-month blocks: Jan to Apr, May to Aug, Sep to Dec. Free-tier draft counts reset each season. */
export function seasonStart(now = new Date()): Date {
  const m = now.getUTCMonth();
  const startMonth = m < 4 ? 0 : m < 8 ? 4 : 8;
  return new Date(Date.UTC(now.getUTCFullYear(), startMonth, 1));
}

export function isPassActive(p: PassLike | null | undefined, now = new Date()): boolean {
  if (!p || p.refundedAt) return false;
  return new Date(p.startsAt) <= now && new Date(p.endsAt) > now;
}

export function entitlementsFor(pass: PassLike | null, opts: { draftsUsed?: number; now?: Date; foundingEligible?: boolean } = {}): Entitlements {
  const active = isPassActive(pass, opts.now) ? pass : null;
  const plan = active ? planFor(active.planCode) : PLANS.free;
  const paid = plan.code !== "free";
  const draftsUsed = opts.draftsUsed ?? 0;
  const cap = plan.features.draftsPerSeason;
  return {
    plan,
    paid,
    passEndsAt: active?.endsAt ?? null,
    promo: active?.promo ?? null,
    features: plan.features,
    draftsUsed,
    draftsRemaining: cap === null ? null : Math.max(0, cap - draftsUsed),
    foundingEligible: Boolean(opts.foundingEligible) && !paid,
  };
}

/** Founding-cohort users get the paid features at onboarding, so they may pick them before the pass exists. */
function effectiveFeatures(e: Entitlements): PlanFeatures {
  return e.foundingEligible ? PLANS[PROMOS.foundingCohort.plan].features : e.features;
}

export function canUseLevel(e: Entitlements, level: number) {
  return effectiveFeatures(e).autopilotLevels.includes(level);
}

export function canUseFrequency(e: Entitlements, f: string) {
  return (effectiveFeatures(e).runFrequency as string[]).includes(f);
}

export function assertEntitled(e: Entitlements, gate: Gate, value?: string | number): void {
  const f = effectiveFeatures(e);
  switch (gate) {
    case "autopilot_level":
      if (!f.autopilotLevels.includes(Number(value))) throw new EntitlementError(gate, `Autopilot lite and Full autopilot need a Season Pass.`);
      return;
    case "run_frequency":
      if (!(f.runFrequency as string[]).includes(String(value))) throw new EntitlementError(gate, "On the free plan Plug runs once a week. Daily runs need a Season Pass.");
      return;
    case "sms":
      if (!f.sms) throw new EntitlementError(gate, `Text updates need a Season Pass.`);
      return;
    case "calendar_feed":
      if (!f.calendarFeed) throw new EntitlementError(gate, `The calendar feed needs a Season Pass.`);
      return;
    case "exports":
      if (!f.exports) throw new EntitlementError(gate, `Tracker exports need a Season Pass.`);
      return;
    case "drafting":
      if (e.draftsRemaining !== null && e.draftsRemaining <= 0 && !e.foundingEligible)
        throw new EntitlementError(gate, "You've used your 5 free drafts this season. A Season Pass makes drafting unlimited.");
      return;
  }
}

/** Founding cohort: first N students who sign up before the cutoff. */
export function foundingEligibleFor(opts: { userCreatedAt: string; foundingPassesIssued: number; alreadyHasFounding: boolean; now?: Date }): boolean {
  const promo = PROMOS.foundingCohort;
  if (!promo.enabled || opts.alreadyHasFounding) return false;
  const cutoff = new Date(promo.signupBefore);
  if (new Date(opts.userCreatedAt) >= cutoff) return false;
  if ((opts.now ?? new Date()) >= new Date(promo.seasonEnds)) return false;
  return opts.foundingPassesIssued < promo.maxUsers;
}
