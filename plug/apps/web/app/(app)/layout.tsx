import Link from "next/link";
import { and, eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { withUser } from "@plug/db";
import { applications, studentProfiles } from "@plug/db/schema";
import { PlugLockup } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { AppNav } from "@/components/app-nav";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { queueCount, onboarded, step } = await withUser(user.userId, async (tx) => {
    const [q] = await tx.select({ n: sql<number>`count(*)::int` }).from(applications).where(and(eq(applications.userId, user.userId), inArray(applications.status, ["queued", "drafted", "needs_you"])));
    const [p] = await tx.select({ done: studentProfiles.onboardingCompletedAt, step: studentProfiles.onboardingStep }).from(studentProfiles).where(eq(studentProfiles.userId, user.userId));
    return { queueCount: q?.n ?? 0, onboarded: Boolean(p?.done), step: p?.step ?? 0 };
  });
  return (
    <div className="min-h-dvh md:pl-60">
      <AppNav queueCount={queueCount} isAdmin={user.role === "admin"} />
      <header className="flex items-center justify-between px-5 pt-4 md:hidden">
        <Link href="/queue" aria-label="Plug" className="inline-flex min-h-[44px] items-center"><PlugLockup height={24} /></Link>
      </header>
      {!onboarded ? (
        <div className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-ink p-4 text-paper md:mx-8">
          <span>Finish setting up so Plug can start sending.</span>
          <Link href={`/onboarding/${Math.min(7, step + 1)}`} className="inline-flex min-h-[44px] items-center rounded-[12px] bg-volt px-4 font-semibold text-ink">Keep going</Link>
        </div>
      ) : null}
      <main className="mx-auto max-w-5xl px-5 pb-28 pt-4 md:px-8 md:pb-12 md:pt-8">{children}</main>
    </div>
  );
}
