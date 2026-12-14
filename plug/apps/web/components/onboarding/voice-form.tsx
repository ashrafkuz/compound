"use client";
import { useActionState, useState } from "react";
import { saveVoiceAction, type StepState } from "@/app/actions/onboarding";
import { SubmitButton } from "../submit-button";
import { ErrorNote, Field } from "../form-bits";
import { buttonClasses } from "@plug/ui";

export function VoiceForm({ samples, interview, redirectTo, submitLabel = "Save and continue" }: { samples: string[]; interview: { whyIndustry: string; ledSomething: string; proudOf: string }; redirectTo?: string; submitLabel?: string }) {
  const [state, action] = useActionState<StepState, FormData>(saveVoiceAction, {});
  const [count, setCount] = useState(Math.max(2, Math.min(5, samples.length || 2)));
  return (
    <form action={action} className="space-y-6">
      {redirectTo ? <input type="hidden" name="redirect" value={redirectTo} /> : null}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Things you wrote</h2>
        <p className="hint">Paste 2 to 5: a college essay, a cover letter, a personal statement, a long text or email. The more it sounds like you, the better.</p>
        {Array.from({ length: count }, (_, i) => (
          <Field key={i} label={`Sample ${i + 1}`}>
            <textarea name="sample" rows={5} defaultValue={samples[i] ?? ""} placeholder="Paste something you wrote" data-testid={`sample-${i}`} />
          </Field>
        ))}
        {count < 5 ? (
          <button type="button" className={buttonClasses("secondary", "sm")} onClick={() => setCount((c) => Math.min(5, c + 1))}>Add another</button>
        ) : null}
        <Field label="Or upload files" hint=".txt, .md, .docx or .pdf">
          <input type="file" name="sampleFiles" multiple accept=".txt,.md,.docx,.pdf,text/plain" className="text-sm" />
        </Field>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Three quick questions</h2>
        <p className="hint">Type like you&apos;d text a friend. Plug uses these stories, in your words, when it writes.</p>
        <Field label="Why this industry? What got you interested?">
          <textarea name="whyIndustry" rows={3} defaultValue={interview.whyIndustry} data-testid="interview-why" />
        </Field>
        <Field label="Tell me about a time you led something.">
          <textarea name="ledSomething" rows={3} defaultValue={interview.ledSomething} data-testid="interview-led" />
        </Field>
        <Field label="Something you're proud of that isn't on your resume.">
          <textarea name="proudOf" rows={3} defaultValue={interview.proudOf} data-testid="interview-proud" />
        </Field>
      </section>
      <ErrorNote error={state.error} />
      <SubmitButton pendingText="Learning your voice..." className="w-full sm:w-auto" testId="voice-submit">{submitLabel}</SubmitButton>
    </form>
  );
}
