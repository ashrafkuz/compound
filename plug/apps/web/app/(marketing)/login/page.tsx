import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignupForm } from "@/components/signup-form";
import { getUser } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  expired: "That link expired or was already used. Get a fresh one below.",
  age: "Plug is for students 18 and older right now.",
  deleted: "This account is being deleted.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const user = await getUser();
  if (user) redirect(sp.next && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/queue");
  return (
    <div className="mx-auto max-w-md space-y-6 px-5 py-14">
      <h1 className="display text-4xl">Sign in to Plug</h1>
      <p className="text-muted">We&apos;ll email you a link. New here? The same link creates your account.</p>
      {sp.error ? (
        <p role="alert" className="rounded-[12px] border border-bad bg-card p-3 text-sm font-medium text-bad">
          {ERRORS[sp.error] ?? ERRORS.expired}
        </p>
      ) : null}
      <SignupForm next={sp.next} cta="Email me a link" />
    </div>
  );
}
