import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { studentContext } from "@/lib/student";
import { describeVoice, STRICT_PRESET } from "@/lib/voice-words";
import { saveVoiceSettingsAction } from "@/app/actions/voice";
import { SubmitButton } from "@/components/submit-button";
import { CheckRow } from "@/components/form-bits";
import { VoiceForm } from "@/components/onboarding/voice-form";

export const metadata: Metadata = { title: "How Plug writes for you" };

export default async function VoicePage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const user = await requireUser("/voice");
  const sp = await searchParams;
  const ctx = await studentContext(user.userId);
  if (!ctx) return null;
  const v = ctx.voice;
  const custom = (v?.personalRules ?? []).filter((r) => !(v?.strict && STRICT_PRESET.includes(r)));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="display text-4xl">How Plug writes for you</h1>
        <p className="text-muted">Plug writes from your record in your voice. It never invents experience, titles, numbers or quotes.</p>
        {sp.saved ? <p role="status" className="mt-1 text-sm font-medium text-ok">Saved.</p> : null}
      </div>

      <section className="space-y-3 rounded-[20px] border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Your voice, in plain words</h2>
        {v ? (
          <ul className="ml-5 list-disc space-y-1">{describeVoice(v).map((s) => <li key={s}>{s}</li>)}</ul>
        ) : (
          <p className="text-muted">Plug hasn&apos;t learned your voice yet. Add a couple of things you wrote below.</p>
        )}
        <p className="hint">Every time you edit a draft, Plug notices. Edits you make three times become rules.</p>
      </section>

      <form action={saveVoiceSettingsAction} className="space-y-3 rounded-[20px] border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Your rules</h2>
        <p className="hint">One per line. Plug treats these as hard rules: a draft that breaks one never gets sent.</p>
        <textarea name="rules" rows={5} defaultValue={custom.join("\n")} placeholder={"Never say passionate\nNo exclamation points"} />
        <CheckRow name="strict" defaultChecked={v?.strict ?? false} label="Strict mode" hint={`Adds: ${STRICT_PRESET.join("; ")}.`} />
        <CheckRow name="alwaysReviewEssays" defaultChecked={ctx.preferences.alwaysReviewEssays} label="Always let me review essay answers" hint="Anything over 300 characters waits for you, even on Full autopilot." />
        <SubmitButton>Save</SubmitButton>
      </form>

      <details className="rounded-[20px] border border-line bg-card p-5">
        <summary className="flex min-h-[44px] cursor-pointer items-center text-xl font-semibold">Writing samples and interview</summary>
        <div className="mt-4">
          <VoiceForm redirectTo="voice" submitLabel="Save and relearn" samples={ctx.writingSamples} interview={{ whyIndustry: ctx.interview.whyIndustry ?? "", ledSomething: ctx.interview.ledSomething ?? "", proudOf: ctx.interview.proudOf ?? "" }} />
        </div>
      </details>
      <p className="text-sm text-muted">Want to see exactly what was sent? Every submission is in your <Link href="/tracker" className="link">tracker</Link> with screenshots.</p>
    </div>
  );
}
