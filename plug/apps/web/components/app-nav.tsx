"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Inbox, Compass, KanbanSquare, Settings, PenLine, CreditCard, Shield, LogOut } from "lucide-react";
import { PlugLockup } from "@plug/ui";
import { signOutAction } from "@/app/actions/auth";

const TABS = [
  { href: "/queue", label: "Queue", icon: Inbox },
  { href: "/feed", label: "Feed", icon: Compass },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];
const MORE = [
  { href: "/voice", label: "Your voice", icon: PenLine },
  { href: "/billing", label: "Plan", icon: CreditCard },
];

export function AppNav({ queueCount, isAdmin }: { queueCount: number; isAdmin: boolean }) {
  const path = usePathname();
  const active = (href: string) => path === href || path.startsWith(`${href}/`);
  return (
    <>
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-paper px-4 py-5 md:flex">
        <Link href="/queue" className="mb-6 inline-flex min-h-[44px] items-center px-2" aria-label="Plug"><PlugLockup height={28} /></Link>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Main">
          {[...TABS, ...MORE, ...(isAdmin ? [{ href: "/admin", label: "Admin", icon: Shield }] : [])].map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className={`flex min-h-[44px] items-center gap-3 rounded-[12px] px-3 font-medium ${active(href) ? "bg-ink text-paper" : "hover:bg-black/5"}`}>
              <Icon size={20} strokeWidth={1.75} aria-hidden />
              <span className="flex-1">{label}</span>
              {href === "/queue" && queueCount > 0 ? <span className="rounded-full bg-volt px-2 text-xs font-bold text-ink">{queueCount}</span> : null}
            </Link>
          ))}
        </nav>
        <form action={signOutAction}>
          <button type="submit" className="flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3 text-left font-medium hover:bg-black/5">
            <LogOut size={20} strokeWidth={1.75} aria-hidden /> Sign out
          </button>
        </form>
      </aside>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden">
        {TABS.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-xs font-medium ${active(href) ? "text-ink" : "text-muted"}`}>
            <Icon size={22} strokeWidth={active(href) ? 2.25 : 1.75} aria-hidden />
            {label}
            {href === "/queue" && queueCount > 0 ? <span className="absolute right-[calc(50%-22px)] top-1.5 rounded-full bg-volt px-1.5 text-[11px] font-bold text-ink">{queueCount}</span> : null}
          </Link>
        ))}
      </nav>
    </>
  );
}
