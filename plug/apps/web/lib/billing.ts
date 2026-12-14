/** Stripe Checkout (one-time payments), passes, sponsor seats and refunds. */
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { PLANS, env, log, planFor, type PlanCode } from "@plug/core";
import { audit, getDb, type Db } from "@plug/db";
import { passes, sponsors } from "@plug/db/schema";

export const PURCHASABLE: PlanCode[] = ["season", "year"];

export function stripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

/** Local simulated checkout: only when Stripe isn't configured and PLUG_ENV=local. */
export function simulatedCheckoutAllowed() {
  return !stripeConfigured() && env.environment === "local";
}

let _stripe: import("stripe").default | null = null;
export async function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not set");
  if (!_stripe) {
    const Stripe = (await import("stripe")).default;
    _stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  }
  return _stripe;
}

export function addMonths(d: Date, months: number) {
  const out = new Date(d);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

export async function createCheckout(user: { userId: string; email: string }, planCode: PlanCode): Promise<string> {
  if (!PURCHASABLE.includes(planCode)) throw new Error("not a purchasable plan");
  const plan = PLANS[planCode];
  const s = await stripe();
  const base = env.appUrl.replace(/\/$/, "");
  const session = await s.checkout.sessions.create({
    mode: "payment",
    allow_promotion_codes: true,
    customer_email: user.email,
    client_reference_id: user.userId,
    metadata: { userId: user.userId, planCode },
    payment_intent_data: { metadata: { userId: user.userId, planCode } },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: plan.priceCents,
          product_data: {
            name: `Plug ${plan.name}`,
            description: planCode === "year" ? "Season Pass for both recruiting seasons. One payment, no auto-renew." : "One 4-month recruiting season. One payment, no auto-renew.",
          },
        },
      },
    ],
    success_url: `${base}/billing?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/billing?status=cancelled`,
  });
  if (!session.url) throw new Error("Stripe returned no checkout URL");
  return session.url;
}

/**
 * Create the pass for a paid checkout. Idempotent on the Stripe session id. A new pass starts when
 * any current pass ends, so buying early never wastes days.
 */
export async function grantPaidPass(db: Db, input: { userId: string; planCode: string; sessionId: string; paymentId: string | null }) {
  const plan = planFor(input.planCode);
  return db.transaction(async (tx) => {
    const [dupe] = await tx.select({ id: passes.id }).from(passes).where(eq(passes.stripeSessionId, input.sessionId));
    if (dupe) return { created: false, passId: dupe.id };
    const now = new Date();
    const [current] = await tx
      .select({ endsAt: passes.endsAt })
      .from(passes)
      .where(and(eq(passes.userId, input.userId), isNull(passes.refundedAt), gt(passes.endsAt, now.toISOString())))
      .orderBy(sql`ends_at desc`)
      .limit(1);
    const start = current ? new Date(current.endsAt) : now;
    const [row] = await tx
      .insert(passes)
      .values({ userId: input.userId, planCode: plan.code, startsAt: start.toISOString(), endsAt: addMonths(start, plan.seasonMonths).toISOString(), stripeSessionId: input.sessionId, stripePaymentId: input.paymentId })
      .onConflictDoNothing()
      .returning();
    if (row) await audit(tx, input.userId, "pass.purchased", row.id, { plan: plan.code });
    return { created: Boolean(row), passId: row?.id ?? null };
  });
}

export type RedeemResult = { ok: true; sponsorName: string } | { ok: false; error: string };

/** Sponsor seat redemption: one seat per student per sponsor, seats counted under a row lock. */
export async function redeemSponsorCode(userId: string, rawCode: string, db: Db = getDb()): Promise<RedeemResult> {
  const code = rawCode.trim().toUpperCase();
  return db.transaction(async (tx) => {
    const rows = await tx.execute(sql`select id, name, seats_bought, seats_used from sponsors where upper(code) = ${code} for update`);
    const sp = (rows as unknown as Array<{ id: string; name: string; seats_bought: number; seats_used: number }>)[0];
    if (!sp) return { ok: false as const, error: "That code doesn't match a sponsor. Check it with whoever gave it to you." };
    const [already] = await tx.select({ id: passes.id }).from(passes).where(and(eq(passes.userId, userId), eq(passes.sponsorId, sp.id)));
    if (already) return { ok: true as const, sponsorName: sp.name };
    if (sp.seats_used >= sp.seats_bought) return { ok: false as const, error: `${sp.name} has used every seat they bought. Ask them about more.` };
    await tx.update(sponsors).set({ seatsUsed: sql`${sponsors.seatsUsed} + 1` }).where(eq(sponsors.id, sp.id));
    const now = new Date();
    await tx.insert(passes).values({ userId, planCode: "sponsored", startsAt: now.toISOString(), endsAt: addMonths(now, PLANS.sponsored.seasonMonths).toISOString(), sponsorId: sp.id, promo: `sponsor:${code}` });
    await audit(tx, userId, "sponsor.redeemed", sp.id);
    return { ok: true as const, sponsorName: sp.name };
  });
}

/** Admin refund: refunds the Stripe payment when there is one, then marks the pass refunded. */
export async function refundPass(passId: string, actor: string, db: Db = getDb()): Promise<{ ok: boolean; message: string }> {
  const [p] = await db.select().from(passes).where(eq(passes.id, passId));
  if (!p) return { ok: false, message: "pass not found" };
  if (p.refundedAt) return { ok: true, message: "already refunded" };
  let stripeNote = "no Stripe payment on this pass";
  if (p.stripePaymentId && stripeConfigured()) {
    try {
      const s = await stripe();
      await s.refunds.create({ payment_intent: p.stripePaymentId, metadata: { passId } });
      stripeNote = "Stripe refund created";
    } catch (e) {
      log.error("stripe refund failed", { error: String(e) });
      return { ok: false, message: `Stripe refund failed: ${String(e)}` };
    }
  }
  await db.update(passes).set({ refundedAt: new Date().toISOString() }).where(eq(passes.id, passId));
  await audit(db, actor, "pass.refunded", passId, { stripe: stripeNote });
  return { ok: true, message: stripeNote };
}

export function sponsorCode(name: string) {
  const stem = name.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 8) || "PLUG";
  return `${stem}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}
