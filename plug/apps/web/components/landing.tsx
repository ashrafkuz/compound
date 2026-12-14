import { Badge } from "@plug/ui";
import { Search, PenLine, ListChecks } from "lucide-react";
import { DemoLoop } from "./demo-loop";
import { SignupForm } from "./signup-form";
import { foundThisWeek } from "@/lib/catalog";
import { PROGRAM_TYPE_LABEL } from "@/lib/tracker";
import { shortDate } from "@/lib/forecast";

export async function Landing({ creatorName }: { creatorName?: string }) {
  const found = await foundThisWeek();
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-12 pt-6 md:grid-cols-2 md:pt-14">
        <div className="space-y-6">
          {creatorName ? <Badge tone="ink">Sent by {creatorName}</Badge> : null}
          <h1 className="display text-5xl sm:text-6xl">Your plug for internships</h1>
          <p className="max-w-md text-lg text-muted">
            Plug finds every early insight day, sophomore program and internship you qualify for, tells you before it opens, and drafts the application in your voice. You tap Send.
          </p>
          <div className="max-w-md">
            <SignupForm />
          </div>
        </div>
        <DemoLoop />
      </section>

      <section aria-labelledby="found-week" className="border-y border-line bg-card">
        <div className="mx-auto max-w-6xl px-5 py-8">
          <h2 id="found-week" className="text-sm font-semibold uppercase tracking-wide text-muted">Found this week</h2>
          {found.length ? (
            <ul className="no-scrollbar mt-4 flex gap-3 overflow-x-auto pb-2" data-testid="found-strip">
              {found.map((p) => (
                <li key={p.id} className="min-w-[240px] rounded-[20px] border border-line bg-paper p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{p.firm}</span>
                    {p.foundFirst ? <Badge tone="ink">Found first</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm">{p.title}</p>
                  <p className="mt-2 text-xs text-muted">
                    {PROGRAM_TYPE_LABEL[p.type] ?? p.type}
                    {p.closesAt ? ` · closes ${shortDate(new Date(p.closesAt))}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-muted">Plug refreshes the catalog every night. New programs show up here.</p>
          )}
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-5 py-14 md:grid-cols-3">
        {[
          { icon: Search, title: "It finds them early", body: "Sophomore programs and insight days open months before most people look. Plug checks hundreds of company pages every night and tells you what you qualify for." },
          { icon: PenLine, title: "It writes like you", body: "Give it your resume and a few things you wrote. Every answer uses only facts from your record, in your voice. Nothing invented." },
          { icon: ListChecks, title: "You stay in charge", body: "Pick how much Plug does on its own. Start with one tap per application. Every submission is saved with screenshots in your tracker." },
        ].map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-[20px] border border-line bg-card p-6">
            <Icon size={24} strokeWidth={1.75} aria-hidden />
            <h3 className="mt-3 text-lg font-semibold">{title}</h3>
            <p className="mt-1 text-muted">{body}</p>
          </div>
        ))}
      </section>

      <section className="bg-ink text-paper">
        <div className="mx-auto max-w-3xl space-y-5 px-5 py-14 text-center">
          <h2 className="display text-4xl">Free to start. $19 a season if you want it all.</h2>
          <p className="text-paper/80">No auto-renew. If Plug doesn&apos;t surface at least 3 programs you qualify for that you hadn&apos;t seen, you get your money back.</p>
          <div className="mx-auto max-w-md text-left">
            <SignupForm dark cta="Start free" />
          </div>
        </div>
      </section>
    </>
  );
}
