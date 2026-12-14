import type { Metadata } from "next";
import Link from "next/link";
import { Download, CalendarPlus, Inbox } from "lucide-react";
import { Badge, Pill, buttonClasses } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { loadTracker } from "@/lib/tracker-data";
import { TRACKER_COLUMNS, columnFor, PROGRAM_TYPE_LABEL, STATUS_LABEL } from "@/lib/tracker";
import { shortDate } from "@/lib/forecast";
import { getEntitlements } from "@/lib/entitlements-db";
import { calendarUrl } from "@/lib/auth";

export const metadata: Metadata = { title: "Tracker" };

export default async function Tracker({ searchParams }: { searchParams: Promise<{ view?: string; status?: string; q?: string; type?: string }> }) {
  const user = await requireUser("/tracker");
  const sp = await searchParams;
  const [{ rows, unplaced }, ent] = await Promise.all([loadTracker(user.userId), getEntitlements(user.userId)]);
  const q = (sp.q ?? "").toLowerCase();
  const filtered = rows.filter((r) => (!sp.status || columnFor(r.status) === sp.status) && (!sp.type || r.type === sp.type) && (!q || r.firm.toLowerCase().includes(q) || r.program.toLowerCase().includes(q)));
  const view = sp.view === "table" ? "table" : "board";
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as Array<[string, string]>);
    return `/tracker${p.toString() ? `?${p}` : ""}`;
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-4xl">Tracker</h1>
          <p className="text-muted">Everything Plug found, drafted and sent, and what happened next.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ent.features.exports ? (
            <a href="/api/export/tracker.csv" className={buttonClasses("secondary", "sm")}><Download size={16} aria-hidden /> CSV</a>
          ) : (
            <Link href="/billing" className={buttonClasses("secondary", "sm")}><Download size={16} aria-hidden /> CSV (Season Pass)</Link>
          )}
          {ent.features.calendarFeed ? (
            <a href={calendarUrl(user.userId).replace(/^https?:/, "webcal:")} className={buttonClasses("secondary", "sm")}><CalendarPlus size={16} aria-hidden /> Add to calendar</a>
          ) : null}
        </div>
      </div>

      {unplaced.length ? (
        <section className="rounded-[20px] border border-line bg-card p-4" aria-labelledby="unplaced">
          <h2 id="unplaced" className="flex items-center gap-2 font-semibold"><Inbox size={18} aria-hidden /> Plug couldn&apos;t place this</h2>
          <p className="hint">Forwarded emails Plug couldn&apos;t match to an application.</p>
          <ul className="mt-2 divide-y divide-line">
            {unplaced.map((m) => (
              <li key={m.id} className="py-2 text-sm"><span className="font-medium">{m.subject ?? "(no subject)"}</span> <span className="text-muted">from {m.from ?? "unknown"}, {shortDate(new Date(m.receivedAt))}</span>{m.classification ? <Badge tone="gray" className="ml-2">{m.classification}</Badge> : null}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Link href={link({ view: undefined })}><Pill active={view === "board"}>Board</Pill></Link>
        <Link href={link({ view: "table" })}><Pill active={view === "table"}>Table</Pill></Link>
        <form action="/tracker" className="ml-auto w-full sm:w-56">
          {sp.view ? <input type="hidden" name="view" value={sp.view} /> : null}
          <input type="text" name="q" defaultValue={sp.q} placeholder="Filter by firm" aria-label="Filter by firm" />
        </form>
      </div>
      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
        <Link href={link({ status: undefined })}><Pill active={!sp.status}>All statuses</Pill></Link>
        {TRACKER_COLUMNS.map((c) => <Link key={c} href={link({ status: sp.status === c ? undefined : c })}><Pill active={sp.status === c}>{c}</Pill></Link>)}
      </div>

      {view === "board" ? (
        <div className="no-scrollbar -mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-4" data-testid="kanban">
          {TRACKER_COLUMNS.map((col) => {
            const items = filtered.filter((r) => columnFor(r.status) === col);
            return (
              <section key={col} className="w-72 shrink-0 snap-start rounded-[20px] bg-[#F1EFE8] p-3" aria-label={col}>
                <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">{col}<span className="text-muted">{items.length}</span></h2>
                <ul className="space-y-2">
                  {items.map((r) => (
                    <li key={r.id}>
                      <Link href={r.isMatchOnly ? r.applyUrl : `/tracker/${r.id}`} className="block rounded-[12px] border border-line bg-card p-3 hover:border-ink">
                        <span className="block text-sm font-semibold">{r.firm}</span>
                        <span className="block text-sm">{r.program}</span>
                        <span className="mt-1 block text-xs text-muted">{STATUS_LABEL[r.status] ?? r.status}{r.closesAt ? ` · closes ${shortDate(new Date(r.closesAt))}` : ""}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[20px] border border-line bg-card">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-muted"><tr><th className="p-3">Firm</th><th className="p-3">Program</th><th className="p-3">Type</th><th className="p-3">Status</th><th className="p-3">Deadline</th><th className="p-3">Sent</th></tr></thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="p-3 font-medium">{r.firm}</td>
                  <td className="p-3">{r.isMatchOnly ? r.program : <Link href={`/tracker/${r.id}`} className="link">{r.program}</Link>}</td>
                  <td className="p-3">{PROGRAM_TYPE_LABEL[r.type] ?? r.type}</td>
                  <td className="p-3">{STATUS_LABEL[r.status] ?? r.status}</td>
                  <td className="p-3">{r.closesAt ? shortDate(new Date(r.closesAt)) : ""}</td>
                  <td className="p-3">{r.submittedAt ? shortDate(new Date(r.submittedAt)) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
