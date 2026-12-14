"use client";
import { useActionState, useState } from "react";
import { finishOnboardingAction, type StepState } from "@/app/actions/onboarding";
import { AutopilotSelector } from "../autopilot-selector";
import { SubmitButton } from "../submit-button";
import { ErrorNote, Field } from "../form-bits";

export interface FinishDefaults {
  level: number; consented: number | null; allowedLevels: number[]; allowedFrequencies: string[]; runFrequency: string; digestTime: string;
  maxPerRun: number; quietUntil: string; smsAllowed: boolean; smsConsentText: string; founding: boolean;
}

const FREQ: Record<string, string> = { daily: "Every day", every_other_day: "Every other day", twice_weekly: "Twice a week", weekly: "Once a week" };

export function FinishForm({ d }: { d: FinishDefaults }) {
  const [state, action] = useActionState<StepState, FormData>(finishOnboardingAction, {});
  const [sms, setSms] = useState(false);
  return (
    <form action={action} className="space-y-6">
      {d.founding ? (
        <p className="rounded-[20px] border border-ink bg-card p-4 text-sm">
          <strong>You&apos;re in the founding cohort.</strong> Finish setup and your spring Season Pass is free, so every level is open to you.
        </p>
      ) : null}
      <AutopilotSelector current={d.level} consented={d.consented} allowed={d.allowedLevels} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="How often Plug looks">
          <select name="runFrequency" defaultValue={d.allowedFrequencies.includes(d.runFrequency) ? d.runFrequency : d.allowedFrequencies[0]}>
            {["daily", "every_other_day", "twice_weekly", "weekly"].map((f) => (
              <option key={f} value={f} disabled={!d.allowedFrequencies.includes(f)}>{FREQ[f]}{d.allowedFrequencies.includes(f) ? "" : " (Season Pass)"}</option>
            ))}
          </select>
        </Field>
        <Field label="Digest time" hint="Your time zone.">
          <input type="time" name="digestTime" defaultValue={d.digestTime} step={900} />
        </Field>
        <Field label="Most applications per run" hint="Plug never sends more than 15 in one run or more than 1 per firm.">
          <input type="number" name="maxPerRun" min={1} max={15} defaultValue={d.maxPerRun} />
        </Field>
        <Field label="Quiet mode until (optional)" hint="Pauses sending during exams. Plug keeps looking.">
          <input type="date" name="quietUntil" defaultValue={d.quietUntil} />
        </Field>
      </div>
      <fieldset className="space-y-2 rounded-[20px] border border-line bg-card p-4">
        <legend className="px-1 font-semibold">Texts (optional)</legend>
        {d.smsAllowed ? (
          <>
            <label className="flex min-h-[44px] items-start gap-3">
              <input type="checkbox" name="smsOptIn" checked={sms} onChange={(e) => setSms(e.target.checked)} className="mt-1" />
              <span className="text-sm">{d.smsConsentText}</span>
            </label>
            {sms ? <Field label="Mobile number"><input type="tel" name="smsPhone" autoComplete="tel" required /></Field> : null}
          </>
        ) : (
          <p className="hint">A one-line text with your digest comes with a Season Pass.</p>
        )}
      </fieldset>
      <ErrorNote error={state.error} />
      <SubmitButton pendingText="Setting up..." className="w-full" testId="finish-submit">Finish and start Plug</SubmitButton>
    </form>
  );
}
