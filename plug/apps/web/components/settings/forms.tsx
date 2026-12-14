"use client";
import { useActionState, useState } from "react";
import { deleteAccountAction, savePreferencesAction, setAutopilotAction, type SettingsState } from "@/app/actions/settings";
import { AutopilotSelector } from "../autopilot-selector";
import { SubmitButton } from "../submit-button";
import { CheckRow, ErrorNote, Field } from "../form-bits";

function Ok({ s }: { s: SettingsState }) {
  return s.ok ? <p role="status" className="text-sm font-medium text-ok">{s.ok}</p> : null;
}

export function AutopilotForm({ current, consented, allowed }: { current: number; consented: number | null; allowed: number[] }) {
  const [state, action] = useActionState<SettingsState, FormData>(setAutopilotAction, {});
  return (
    <form action={action} className="space-y-3">
      <AutopilotSelector current={current} consented={consented} allowed={allowed} />
      <ErrorNote error={state.error} />
      <Ok s={state} />
      <SubmitButton testId="autopilot-save">Save autopilot level</SubmitButton>
    </form>
  );
}

const FREQ: Record<string, string> = { daily: "Every day", every_other_day: "Every other day", twice_weekly: "Twice a week", weekly: "Once a week" };

export function PreferencesForm({ d }: { d: { runFrequency: string; allowedFrequencies: string[]; digestChannel: string; digestTime: string; maxPerRun: number; quietUntil: string; showLowFit: boolean; smsAllowed: boolean; smsOn: boolean; smsConsentText: string } }) {
  const [state, action] = useActionState<SettingsState, FormData>(savePreferencesAction, {});
  const [channel, setChannel] = useState(d.digestChannel);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="How often Plug looks">
          <select name="runFrequency" defaultValue={d.runFrequency}>
            {["daily", "every_other_day", "twice_weekly", "weekly"].map((f) => <option key={f} value={f} disabled={!d.allowedFrequencies.includes(f)}>{FREQ[f]}{d.allowedFrequencies.includes(f) ? "" : " (Season Pass)"}</option>)}
          </select>
        </Field>
        <Field label="Digest">
          <select name="digestChannel" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="email">Email</option>
            <option value="email_sms" disabled={!d.smsAllowed}>Email and text{d.smsAllowed ? "" : " (Season Pass)"}</option>
            <option value="none">Off</option>
          </select>
        </Field>
        <Field label="Digest time"><input type="time" name="digestTime" defaultValue={d.digestTime} step={900} /></Field>
        <Field label="Most applications per run" hint="Never more than 15, and 1 per firm."><input type="number" name="maxPerRun" min={1} max={15} defaultValue={d.maxPerRun} /></Field>
        <Field label="Quiet mode until" hint="Pauses sending. Plug keeps looking."><input type="date" name="quietUntil" defaultValue={d.quietUntil} /></Field>
      </div>
      {channel === "email_sms" && !d.smsOn ? (
        <div className="space-y-2 rounded-[20px] border border-line bg-card p-4">
          <Field label="Mobile number"><input type="tel" name="smsPhone" autoComplete="tel" /></Field>
          <label className="flex min-h-[44px] items-start gap-3"><input type="checkbox" name="smsConsent" className="mt-1" /><span className="text-sm">{d.smsConsentText}</span></label>
        </div>
      ) : null}
      <CheckRow name="showLowFit" defaultChecked={d.showLowFit} label="Show me everything" hint="Includes matches with a fit under 40." />
      <ErrorNote error={state.error} />
      <Ok s={state} />
      <SubmitButton>Save</SubmitButton>
    </form>
  );
}

export function DeleteForm() {
  const [state, action] = useActionState<SettingsState, FormData>(deleteAccountAction, {});
  return (
    <form action={action} className="space-y-3">
      <Field label="Type DELETE to confirm"><input type="text" name="confirm" autoComplete="off" /></Field>
      <ErrorNote error={state.error} />
      <SubmitButton variant="danger" pendingText="Deleting...">Delete my account and data</SubmitButton>
    </form>
  );
}
