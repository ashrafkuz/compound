import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { loadTimeline } from "@/lib/tracker-data";
import { STATUS_LABEL } from "@/lib/tracker";

export const metadata: Metadata = { title: "Application" };

const KIND: Record<string, string> = {
  found: "Found", drafted: "Drafted", filled: "Form filled", queued: "Waiting on you", approved: "You approved it", submitted: "Submitted", confirmation: "Confirmation saved",
  skipped: "Skipped", needs_you: "Needs you", status: "Status changed", interview: "Interview", assessment: "Assessment", rejected: "Rejected", offer: "Offer",
  answer_regenerated: "Answer rewritten", email: "Email received", failed: "Didn't go through",
};

export default async function Timeline({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await requireUser(`/tracker/${id}`);
  const t = await loadTimeline(user.userId, id);
  if (!t) notFound();
  return (
    <div className="space-y-5">
      <Link href="/tracker" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold"><ArrowLeft size={16} aria-hidden /> Tracker</Link>
      <div>
        <p className="text-sm font-semibold text-muted">{t.firm}</p>
        <h1 className="display text-3xl">{t.p.title}</h1>
        <div className="mt-2 flex flex-wrap gap-2"><Badge tone={t.a.status === "submitted" || t.a.status === "offer" ? "green" : "gray"}>{STATUS_LABEL[t.a.status] ?? t.a.status}</Badge>{t.a.autopilotLevelUsed !== null ? <Badge tone="gray">Level {t.a.autopilotLevelUsed}</Badge> : null}</div>
      </div>
      <ol className="space-y-3 border-l-2 border-line pl-4">
        {t.events.length === 0 ? <li className="text-muted">No events yet.</li> : null}
        {t.events.map((e) => (
          <li key={e.id} className="relative">
            <span className="absolute -left-[23px] top-1.5 h-3 w-3 rounded-full bg-ink" aria-hidden />
            <p className="font-semibold">{KIND[e.kind] ?? e.kind}</p>
            <p className="text-xs text-muted">{new Date(e.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</p>
            {typeof e.payload?.message === "string" ? <p className="text-sm">{e.payload.message}</p> : null}
            {e.screenshotPath ? (
              <a href={`/api/screenshots/${e.id}`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/screenshots/${e.id}`} alt={`Screenshot: ${KIND[e.kind] ?? e.kind}`} className="h-48 w-auto rounded-[12px] border border-line object-cover object-top" />
              </a>
            ) : null}
          </li>
        ))}
      </ol>
      {t.a.confirmation ? (
        <section className="rounded-[20px] border border-line bg-card p-4">
          <h2 className="font-semibold">Confirmation</h2>
          <p className="whitespace-pre-wrap text-sm text-muted">{String((t.a.confirmation as { text?: string }).text ?? "")}</p>
        </section>
      ) : null}
    </div>
  );
}
