import type { Metadata } from "next";
import { Check } from "lucide-react";
import { PLANS, PROMOS } from "@plug/core";
import { Badge } from "@plug/ui";
import { SignupForm } from "@/components/signup-form";

export const metadata: Metadata = { title: "Pricing" };

function dollars(c: number) {
  return c === 0 ? "$0" : `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
}

const FREQ: Record<string, string> = { daily: "Daily runs", every_other_day: "Every other day", twice_weekly: "Twice a week", weekly: "Weekly runs" };

export default function Pricing() {
  const tiers = [PLANS.free, PLANS.season, PLANS.year];
  return (
    <div className="mx-auto max-w-5xl space-y-10 px-5 py-10">
      <div className="space-y-3">
        <h1 className="display text-5xl">Pricing</h1>
        <p className="max-w-xl text-lg text-muted">Pay once for a recruiting season. No subscription, no auto-renew.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {tiers.map((p) => {
          const f = p.features;
          const items = [
            "Discovery and matching", "Tracker",
            f.draftsPerSeason === null ? "Unlimited drafting" : `${f.draftsPerSeason} drafted applications per season`,
            f.autopilotLevels.length === 4 ? "Every autopilot level" : "Scout and Co-pilot",
            f.digest === "daily" ? "Daily digest" : "Weekly digest",
            FREQ[f.runFrequency[0]!] ?? "Weekly runs",
            ...(f.sms ? ["Text updates"] : []), ...(f.calendarFeed ? ["Calendar feed"] : []), ...(f.exports ? ["Exports"] : []),
          ];
          return (
            <div key={p.code} className={`rounded-[20px] border p-6 ${p.code === "season" ? "border-ink bg-card" : "border-line bg-card"}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">{p.name}</h2>
                {p.code === "season" ? <Badge>Most picked</Badge> : null}
              </div>
              <p className="display mt-2 text-5xl">{dollars(p.priceCents)}</p>
              <p className="text-sm text-muted">{p.code === "free" ? "Forever" : p.code === "year" ? "Once, both seasons" : "Once, for a 4-month season"}</p>
              <ul className="mt-5 space-y-2">
                {items.map((i) => (
                  <li key={i} className="flex gap-2"><Check size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />{i}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-[20px] bg-ink p-6 text-paper">
          <h2 className="text-lg font-semibold">The Find-it-first guarantee</h2>
          <p className="mt-2 text-paper/80">If your Season Pass doesn&apos;t surface at least 3 programs you qualify for that you hadn&apos;t already seen, ask for a refund and you get all of it back. No proof needed.</p>
        </div>
        <div className="rounded-[20px] border border-line bg-card p-6">
          <h2 className="text-lg font-semibold">Founding cohort</h2>
          <p className="mt-2 text-muted">
            The first {PROMOS.foundingCohort.maxUsers} students who sign up before Feb 15, 2027 get the spring 2027 Season Pass free. In return we ask for a 10-minute feedback call.
          </p>
        </div>
        <div className="rounded-[20px] border border-line bg-card p-6 md:col-span-2">
          <h2 className="text-lg font-semibold">Clubs, first-gen programs and career centers</h2>
          <p className="mt-2 text-muted">
            Buy Season Passes for your members: ${(PROMOS.sponsorSeatPriceCents.min25 / 100).toFixed(0)} a seat for 25 or more, ${(PROMOS.sponsorSeatPriceCents.min100 / 100).toFixed(0)} a seat for 100 or more. You get one code your members redeem. Email us to set it up.
          </p>
        </div>
      </div>
      <div className="max-w-md">
        <SignupForm cta="Start free" />
      </div>
    </div>
  );
}
