import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, MapPin, ExternalLink } from "lucide-react";
import { Badge, Pill } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { studentContext } from "@/lib/student";
import { loadFeed, type FeedItem } from "@/lib/feed";
import { shortDate, relativeFromNow } from "@/lib/forecast";
import { INDUSTRY_LABEL, PROGRAM_TYPE_LABEL, STATUS_LABEL } from "@/lib/tracker";
import { TrackOnMount } from "@/components/analytics";

export const metadata: Metadata = { title: "Feed" };

const GROUPS: Array<{ key: FeedItem["group"]; title: string; empty: string }> = [
  { key: "closing_week", title: "Closing this week", empty: "Nothing you qualify for closes in the next 7 days." },
  { key: "open_now", title: "Open now", empty: "Nothing open right now. Plug checks again tonight." },
  { key: "opens_soon", title: "Opens soon", empty: "No forecasts yet." },
];

function Card({ m }: { m: FeedItem }) {
  return (
    <li className="rounded-[20px] border border-line bg-card p-4" data-testid="feed-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{m.firm}</span>
        {m.foundFirst ? <Badge tone="ink">Found first</Badge> : null}
        {m.status ? <Badge tone="gray">{STATUS_LABEL[m.status] ?? m.status}</Badge> : null}
        <span className="ml-auto text-sm font-semibold" aria-label={`Fit ${m.fit} out of 100`}>{m.fit} fit</span>
      </div>
      <p className="mt-1 text-lg">{m.title}</p>
      <p className="mt-1 text-sm text-muted">{m.reason}</p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        <span>{PROGRAM_TYPE_LABEL[m.type] ?? m.type}{m.track ? ` · ${INDUSTRY_LABEL[m.track] ?? m.track}` : ""}</span>
        {m.locations.length ? <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden />{m.locations.join(", ")}</span> : null}
        {m.closesAt ? (
          <span className="inline-flex items-center gap-1"><CalendarClock size={14} aria-hidden />{m.rolling ? "Rolling, " : ""}closes {shortDate(new Date(m.closesAt))} ({relativeFromNow(new Date(m.closesAt))})</span>
        ) : m.rolling ? <span>Rolling</span> : null}
      </div>
      {m.forecast ? <p className="mt-2 text-sm font-medium">{m.forecast}</p> : null}
      <a href={m.applyUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-link underline">
        Official page <ExternalLink size={14} aria-hidden />
      </a>
    </li>
  );
}

export default async function Feed({ searchParams }: { searchParams: Promise<{ type?: string; track?: string; q?: string; first?: string; all?: string }> }) {
  const user = await requireUser("/feed");
  const sp = await searchParams;
  const ctx = await studentContext(user.userId);
  const { items, preview } = await loadFeed(user.userId, sp.all === "1" || Boolean(ctx?.preferences.showLowFit));
  const q = (sp.q ?? "").toLowerCase();
  const filtered = items.filter((m) => (!sp.type || m.type === sp.type) && (!sp.track || m.track === sp.track) && (!sp.first || m.foundFirst) && (!q || m.firm.toLowerCase().includes(q) || m.title.toLowerCase().includes(q)));
  const types = [...new Set(items.map((i) => i.type))];
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as Array<[string, string]>);
    return `/feed${p.toString() ? `?${p}` : ""}`;
  };
  return (
    <div className="space-y-6">
      <TrackOnMount event="match_viewed" props={{ count: items.length, preview }} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-4xl">Your matches</h1>
          <p className="text-muted">{items.length} programs you qualify for{preview ? ". First look: Plug scores these properly on its first run." : "."}</p>
        </div>
        <form className="w-full sm:w-64" action="/feed">
          <label className="sr-only" htmlFor="feed-q">Search</label>
          <input id="feed-q" type="text" name="q" defaultValue={sp.q} placeholder="Search firm or program" />
        </form>
      </div>
      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5" aria-label="Filters">
        <Link href={qs({ type: undefined, first: undefined })}><Pill active={!sp.type && !sp.first}>All</Pill></Link>
        <Link href={qs({ first: sp.first ? undefined : "1" })}><Pill active={Boolean(sp.first)}>Found first</Pill></Link>
        {types.map((t) => (
          <Link key={t} href={qs({ type: sp.type === t ? undefined : t })}><Pill active={sp.type === t}>{PROGRAM_TYPE_LABEL[t] ?? t}</Pill></Link>
        ))}
        <Link href={qs({ all: sp.all ? undefined : "1" })}><Pill active={Boolean(sp.all)}>Show me everything</Pill></Link>
      </div>
      {filtered.length === 0 ? (
        <div className="rounded-[20px] border border-line bg-card p-6 text-center">
          <p className="font-semibold">No matches here yet.</p>
          <p className="text-muted">Plug checks every night. Widen what you want in <Link href="/settings" className="link">Settings</Link>.</p>
        </div>
      ) : (
        GROUPS.map((g) => {
          const list = filtered.filter((m) => m.group === g.key);
          return (
            <section key={g.key} aria-labelledby={`g-${g.key}`} className="space-y-3">
              <h2 id={`g-${g.key}`} className="text-sm font-semibold uppercase tracking-wide text-muted">{g.title} ({list.length})</h2>
              {list.length ? <ul className="grid gap-3 lg:grid-cols-2">{list.map((m) => <Card key={m.programId} m={m} />)}</ul> : <p className="text-sm text-muted">{g.empty}</p>}
            </section>
          );
        })
      )}
    </div>
  );
}
