import type { Metadata } from "next";
import { PlugAppIcon, PlugLockup, PlugMark } from "@plug/ui";

export const metadata: Metadata = { title: "Creator kit" };

export default function Press() {
  return (
    <div className="mx-auto max-w-3xl space-y-10 px-5 py-10">
      <div className="space-y-3">
        <h1 className="display text-5xl">Creator kit</h1>
        <p className="text-lg text-muted">Everything you need to post about Plug. Viewers comment PLUG and get the link by DM.</p>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Logo</h2>
        <div className="flex flex-wrap items-center gap-6 rounded-[20px] border border-line bg-card p-6">
          <PlugMark size={64} />
          <PlugAppIcon size={64} />
          <PlugLockup height={48} />
        </div>
        <p className="text-sm text-muted">Don&apos;t rotate, recolor or add shadows. Keep one prong&apos;s height of space around it.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Approved claims</h2>
        <ul className="space-y-1">
          <li>Plug finds internships, early insight days, diversity programs, fellowships and scholarships you qualify for.</li>
          <li>It drafts and fills applications in your voice using only facts from your resume and your answers.</li>
          <li>You choose how much it sends on its own. The default waits for your tap.</li>
          <li>Free to start. Season Pass is $19 once, no auto-renew.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Required disclosure</h2>
        <p className="rounded-[12px] bg-ink p-4 font-mono text-sm text-volt">#ad Paid partnership with Plug.</p>
        <p className="text-muted">Put it at the start of the caption and use Instagram&apos;s paid partnership label.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Not allowed</h2>
        <ul className="space-y-1">
          <li>Guaranteed interviews, offers or results of any kind.</li>
          <li>Anything about beating or getting past AI detectors.</li>
          <li>&quot;Applies to 1,000 jobs&quot; or any volume claim.</li>
          <li>Made-up user results, testimonials or numbers.</li>
          <li>Any university&apos;s name, logo or landmarks.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Your link</h2>
        <p className="text-muted">
          Your page lives at <code className="rounded bg-card px-1">/ig/your-name</code>. Add your UTM (utm_source=instagram&amp;utm_campaign=your-name) so sign-ups count for you. The DM reads: &quot;Here&apos;s your plug: [link]. Sign up with your school email and it starts looking tonight.&quot;
        </p>
      </section>
    </div>
  );
}
