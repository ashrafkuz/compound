import type { Metadata } from "next";
import { Check } from "lucide-react";
import { PLANS, PROMOS } from "@plug/core";
import { Badge } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/entitlements-db";
import { simulatedCheckoutAllowed, stripeConfigured } from "@/lib/billing";
import { checkoutAction } from "@/app/actions/billing";
import { SubmitButton } from "@/components/submit-button";
import { TrackOnMount } from "@/components/analytics";
import { shortDate } from "@/lib/forecast";

export const metadata: Metadata = { title: "Your plan" };

export default async function Billing({ searchParams }: { searchParams: Promise<{ status?: string; plan?: string; simulated?: string }> }) {
  const user = await requireUser("/billing");
  const sp = await searchParams;
  const ent = await getEntitlements(user.userId);
  const canBuy = stripeConfigured() || simulatedCheckoutAllowed();
  return (
    <div className="space-y-5">
      {sp.status === "success" ? <TrackOnMount event="checkout_completed" props={{ plan: sp.plan ?? "unknown" }} /> : null}
      <div>
        <h1 className="display text-4xl">Your plan</h1>
        <p className="text-muted">
          {ent.paid ? `${ent.plan.name}, active until ${shortDate(new Date(ent.passEndsAt!))}.` : `Free plan. ${ent.draftsRemaining ?? 0} of ${PLANS.free.features.draftsPerSeason} drafts left this season.`}
        </p>
      </div>
      {sp.status === "success" ? <p role="status" className="rounded-[12px] border border-ok bg-card p-3 font-medium text-ok">You&apos;re set. Every autopilot level and daily runs are on.{sp.simulated ? " (Local simulated checkout: no money moved.)" : ""}</p> : null}
      {sp.status === "cancelled" ? <p className="rounded-[12px] border border-line bg-card p-3">Checkout cancelled. Nothing was charged.</p> : null}
      {sp.status === "unavailable" ? <p role="alert" className="rounded-[12px] border border-bad bg-card p-3 text-bad">Payments aren&apos;t set up here yet.</p> : null}
      {ent.foundingEligible ? <p className="rounded-[20px] bg-ink p-4 text-paper">You&apos;re in the founding cohort. Finish setup and the spring Season Pass is free.</p> : null}
      {simulatedCheckoutAllowed() ? (
        <p className="rounded-[12px] border-2 border-dashed border-ink bg-card p-3 text-sm font-semibold" data-testid="simulated-checkout-note">Local simulated checkout. Stripe isn&apos;t configured, so buying here creates a pass without charging anything. This only works when PLUG_ENV=local.</p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {[PLANS.season, PLANS.year].map((p) => (
          <div key={p.code} className="rounded-[20px] border border-line bg-card p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{p.name}</h2>{p.code === "year" ? <Badge tone="gray">Both seasons</Badge> : null}</div>
            <p className="display mt-2 text-5xl">${(p.priceCents / 100).toFixed(0)}</p>
            <p className="text-sm text-muted">One payment. No auto-renew.</p>
            <ul className="mt-4 space-y-1 text-sm">
              {["Daily runs", "Unlimited drafting", "Every autopilot level", "Daily digest and texts", "Calendar feed and exports"].map((i) => <li key={i} className="flex gap-2"><Check size={16} className="mt-0.5" aria-hidden />{i}</li>)}
            </ul>
            {canBuy ? (
              <form action={checkoutAction} className="mt-5">
                <input type="hidden" name="plan" value={p.code} />
                <SubmitButton className="w-full" pendingText="Opening checkout..." testId={`buy-${p.code}`}>{ent.paid ? "Add another season" : `Get the ${p.name}`}</SubmitButton>
              </form>
            ) : null}
          </div>
        ))}
      </div>
      <div className="rounded-[20px] border border-line bg-card p-5 text-sm">
        <p className="font-semibold">Find-it-first guarantee</p>
        <p className="text-muted">If your Season Pass doesn&apos;t surface at least 3 programs you qualify for that you hadn&apos;t seen, reply to your receipt and you get a full refund. No proof needed.</p>
        <p className="mt-2 text-muted">Have a promo code? Enter it at checkout. Got a code from a club? Open the link they sent you. The first {PROMOS.foundingCohort.maxUsers} students who sign up before Feb 15, 2027 get the spring pass free.</p>
      </div>
    </div>
  );
}
