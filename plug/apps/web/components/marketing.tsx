import Link from "next/link";
import { PlugLockup, buttonClasses } from "@plug/ui";

export function MarketingHeader({ dark }: { dark?: boolean }) {
  return (
    <header className={dark ? "bg-ink text-paper" : "bg-paper"}>
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Link href="/" aria-label="Plug home" className="min-h-[44px] inline-flex items-center">
          <PlugLockup height={30} onDark={dark} />
        </Link>
        <nav className="flex items-center gap-1 text-sm font-medium">
          <Link href="/how-it-works" className="hidden min-h-[44px] items-center px-3 sm:inline-flex">How it works</Link>
          <Link href="/pricing" className="hidden min-h-[44px] items-center px-3 sm:inline-flex">Pricing</Link>
          <Link href="/faq" className="hidden min-h-[44px] items-center px-3 md:inline-flex">FAQ</Link>
          <Link href="/login" className={buttonClasses(dark ? "primary" : "secondary", "sm")}>Sign in</Link>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-line bg-paper">
      <div className="mx-auto grid max-w-6xl gap-6 px-5 py-10 text-sm sm:grid-cols-[1fr_auto]">
        <div className="space-y-2">
          <PlugLockup height={24} />
          <p className="text-muted">Plug finds programs, drafts applications in your voice, and tracks all of it. You stay in control of what gets sent.</p>
          <p className="text-muted">{process.env.POSTAL_ADDRESS || "Plug, Berkeley, CA"}</p>
        </div>
        <nav className="grid grid-cols-2 gap-x-8 gap-y-1">
          {[
            ["/how-it-works", "How it works"], ["/pricing", "Pricing"], ["/faq", "FAQ"], ["/press", "Creators and press"],
            ["/privacy", "Privacy"], ["/terms", "Terms"],
          ].map(([href, label]) => (
            <Link key={href} href={href!} className="inline-flex min-h-[44px] items-center text-ink hover:underline">{label}</Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}

export function Prose({ children }: { children: React.ReactNode }) {
  return <div className="prose mx-auto max-w-2xl space-y-4 px-5 py-10 [&_h1]:display [&_h1]:text-4xl [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:text-ink">{children}</div>;
}
