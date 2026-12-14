import Link from "next/link";
import { PlugLockup } from "@plug/ui";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  await requireUser("/onboarding/1");
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-2xl items-center justify-between px-5 py-4">
        <Link href="/queue" aria-label="Plug" className="inline-flex min-h-[44px] items-center"><PlugLockup height={26} /></Link>
      </header>
      <main className="mx-auto max-w-2xl px-5 pb-16">{children}</main>
    </div>
  );
}
