import Link from "next/link";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

const NAV = [
  ["/admin", "Overview"], ["/admin/sources", "Sources"], ["/admin/catalog", "Catalog + QA"], ["/admin/firm-rules", "Firm rules"], ["/admin/runs", "Runs"],
  ["/admin/submissions", "Submissions"], ["/admin/switches", "Kill switches"], ["/admin/users", "Users"], ["/admin/passes", "Passes + refunds"],
  ["/admin/sponsors", "Sponsors"], ["/admin/costs", "AI costs"],
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <div className="min-h-dvh bg-white text-sm">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <strong className="mr-4">Plug admin</strong>
        {NAV.map(([href, label]) => <Link key={href} href={href!} className="inline-flex min-h-[44px] items-center px-2 underline-offset-2 hover:underline">{label}</Link>)}
        <span className="ml-auto text-muted">{admin.email}</span>
        <Link href="/queue" className="inline-flex min-h-[44px] items-center px-2">Back to app</Link>
      </header>
      <main className="mx-auto max-w-7xl space-y-6 p-4 [&_table]:w-full [&_td]:border-b [&_td]:border-line [&_td]:p-2 [&_td]:align-top [&_th]:border-b [&_th]:border-line [&_th]:p-2 [&_th]:text-left [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-semibold">{children}</main>
    </div>
  );
}
