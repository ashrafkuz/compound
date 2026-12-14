import type { Metadata } from "next";
import Link from "next/link";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@plug/db";
import { sponsors } from "@plug/db/schema";
import { PlugLockup, buttonClasses } from "@plug/ui";
import { getUser } from "@/lib/session";
import { redeemAction } from "@/app/actions/billing";

export const metadata: Metadata = { title: "Redeem a sponsored seat" };
export const dynamic = "force-dynamic";

export default async function Redeem({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { code } = await params;
  const sp = await searchParams;
  const [sponsor] = await getDb().select({ name: sponsors.name, left: sql<number>`seats_bought - seats_used` }).from(sponsors).where(eq(sql`upper(${sponsors.code})`, code.toUpperCase()));
  const user = await getUser();
  return (
    <main className="mx-auto max-w-md space-y-6 px-5 py-10">
      <Link href="/" className="inline-flex min-h-[44px] items-center"><PlugLockup height={28} /></Link>
      {!sponsor ? (
        <>
          <h1 className="display text-4xl">That code didn&apos;t work</h1>
          <p className="text-muted">Check it with whoever gave it to you.</p>
        </>
      ) : sp.ok ? (
        <>
          <h1 className="display text-4xl">You&apos;re set</h1>
          <p className="text-muted">{sponsor.name} covered your Season Pass. Every autopilot level, daily runs and the daily digest are on.</p>
          <Link href="/queue" className={buttonClasses("primary", "lg", "w-full")}>Go to Plug</Link>
        </>
      ) : (
        <>
          <h1 className="display text-4xl">{sponsor.name} has you covered</h1>
          <p className="text-muted">Redeem this code for a free Season Pass. {sponsor.left > 0 ? `${sponsor.left} seats left.` : "No seats left right now."}</p>
          {sp.error ? <p role="alert" className="text-sm font-medium text-bad">{sp.error}</p> : null}
          {user ? (
            <form action={redeemAction}>
              <input type="hidden" name="code" value={code} />
              <button type="submit" className={buttonClasses("primary", "lg", "w-full")} disabled={sponsor.left <= 0}>Redeem my seat</button>
            </form>
          ) : (
            <Link href={`/login?next=${encodeURIComponent(`/redeem/${code}`)}`} className={buttonClasses("primary", "lg", "w-full")}>Sign in with your school email</Link>
          )}
        </>
      )}
    </main>
  );
}
