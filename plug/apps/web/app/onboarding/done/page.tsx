import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { AUTOPILOT_LEVELS } from "@plug/core/checks/autopilot";
import { buttonClasses } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { TrackOnMount } from "@/components/analytics";

export const metadata: Metadata = { title: "You're set" };
export const dynamic = "force-dynamic";

export default async function Done({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser();
  const sp = await searchParams;
  const level = AUTOPILOT_LEVELS.find((l) => l.level === Number(sp.level ?? 1));
  return (
    <div className="space-y-6 py-10" data-testid="onboarding-done">
      <TrackOnMount event="onboarding_step_completed" props={{ step: 7 }} />
      <CheckCircle2 size={40} strokeWidth={1.75} aria-hidden />
      <h1 className="display text-5xl">Plug starts looking tonight</h1>
      <p className="text-lg text-muted">
        {sp.queued === "1" ? "Your first run is already queued, so matches may show up in a few minutes." : "Your first run happens tonight."} You&apos;re on {level?.name ?? "Co-pilot"}. Your digest lands every morning.
      </p>
      {sp.founding ? <p className="rounded-[20px] bg-ink p-4 text-paper">Founding cohort: your spring Season Pass is on us. Thanks for helping shape Plug.</p> : null}
      {sp.referral ? <p className="rounded-[20px] border border-line bg-card p-4">Your friend&apos;s link worked. You both got 7 extra days.</p> : null}
      <div className="flex flex-wrap gap-3">
        <Link href="/feed" className={buttonClasses("primary", "lg")}>See your matches</Link>
        <Link href="/settings#forwarding" className={buttonClasses("secondary", "lg")}>Set up email forwarding</Link>
      </div>
    </div>
  );
}
