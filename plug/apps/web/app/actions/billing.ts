"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { getDb } from "@plug/db";
import type { PlanCode } from "@plug/core";
import { requireUser } from "@/lib/session";
import { str } from "@/lib/forms";
import { createCheckout, grantPaidPass, PURCHASABLE, redeemSponsorCode, simulatedCheckoutAllowed, stripeConfigured } from "@/lib/billing";

export async function checkoutAction(form: FormData) {
  const user = await requireUser("/billing");
  const plan = str(form, "plan") as PlanCode;
  if (!PURCHASABLE.includes(plan)) redirect("/billing?status=error");
  if (stripeConfigured()) {
    const url = await createCheckout({ userId: user.userId, email: user.email }, plan);
    redirect(url);
  }
  if (!simulatedCheckoutAllowed()) redirect("/billing?status=unavailable");
  // Local simulated checkout (PLUG_ENV=local and no Stripe key): no money moves.
  await grantPaidPass(getDb(), { userId: user.userId, planCode: plan, sessionId: `sim_${randomUUID()}`, paymentId: null });
  redirect(`/billing?status=success&plan=${plan}&simulated=1`);
}

export async function redeemAction(form: FormData) {
  const code = str(form, "code", 60);
  const user = await requireUser(`/redeem/${encodeURIComponent(code)}`);
  const res = await redeemSponsorCode(user.userId, code);
  if (!res.ok) redirect(`/redeem/${encodeURIComponent(code)}?error=${encodeURIComponent(res.error)}`);
  redirect(`/redeem/${encodeURIComponent(code)}?ok=1`);
}
