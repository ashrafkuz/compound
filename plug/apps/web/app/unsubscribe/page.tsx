import type { Metadata } from "next";
import Link from "next/link";
import { PlugLockup } from "@plug/ui";
import { verifyUserToken } from "@/lib/auth";
import { unsubscribeAction } from "@/app/actions/settings";

export const metadata: Metadata = { title: "Unsubscribe" };
export const dynamic = "force-dynamic";

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ t?: string; done?: string }> }) {
  const sp = await searchParams;
  const valid = sp.t ? verifyUserToken("unsub", sp.t) : null;
  return (
    <main className="mx-auto max-w-md space-y-6 px-5 py-10">
      <Link href="/" className="inline-flex min-h-[44px] items-center"><PlugLockup height={28} /></Link>
      {sp.done ? (
        <>
          <h1 className="display text-4xl">You&apos;re unsubscribed</h1>
          <p className="text-muted">No more digests or alerts. Plug still keeps your tracker up to date, and you can turn emails back on in Settings.</p>
        </>
      ) : valid ? (
        <>
          <h1 className="display text-4xl">Stop Plug emails?</h1>
          <p className="text-muted">You won&apos;t get the daily digest or alerts. Sign-in links still come through.</p>
          <form action={unsubscribeAction}>
            <input type="hidden" name="t" value={sp.t} />
            <button type="submit" className="min-h-[44px] w-full rounded-[12px] bg-ink px-4 font-semibold text-paper">Unsubscribe</button>
          </form>
        </>
      ) : (
        <>
          <h1 className="display text-4xl">That link didn&apos;t work</h1>
          <p className="text-muted">Sign in and turn off emails in Settings instead.</p>
        </>
      )}
    </main>
  );
}
