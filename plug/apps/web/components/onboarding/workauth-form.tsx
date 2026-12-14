"use client";
import { useActionState, useState } from "react";
import { saveWorkAuthAction, type StepState } from "@/app/actions/onboarding";
import { SubmitButton } from "../submit-button";
import { ErrorNote, TextField } from "../form-bits";

const STATUS = [
  { v: "us_citizen", l: "US citizen" },
  { v: "permanent_resident", l: "US permanent resident (green card)" },
  { v: "visa", l: "On a visa (for example F-1)" },
  { v: "other", l: "Something else" },
];

export function WorkAuthForm({ d, redirectTo, submitLabel = "Save and continue" }: { d: { status: string; visaType: string; sponsorNow: string; sponsorFuture: string }; redirectTo?: string; submitLabel?: string }) {
  const [state, action] = useActionState<StepState, FormData>(saveWorkAuthAction, {});
  const [status, setStatus] = useState(d.status);
  return (
    <form action={action} className="space-y-5">
      {redirectTo ? <input type="hidden" name="redirect" value={redirectTo} /> : null}
      <fieldset className="space-y-1">
        <legend className="mb-1 font-semibold">Your status in the US</legend>
        {STATUS.map((s) => (
          <label key={s.v} className="flex min-h-[44px] cursor-pointer items-center gap-3">
            <input type="radio" name="status" value={s.v} defaultChecked={d.status === s.v} onChange={() => setStatus(s.v)} required />
            <span>{s.l}</span>
          </label>
        ))}
      </fieldset>
      {status === "visa" ? <TextField label="Visa type" name="visaType" defaultValue={d.visaType} placeholder="F-1" required /> : null}
      {[
        { name: "sponsorNow", label: "Will you need visa sponsorship to do this internship?", def: d.sponsorNow },
        { name: "sponsorFuture", label: "Will you need sponsorship for a full-time job later?", def: d.sponsorFuture },
      ].map((q) => (
        <fieldset key={q.name}>
          <legend className="mb-1 font-semibold">{q.label}</legend>
          <div className="flex gap-6">
            {["yes", "no"].map((v) => (
              <label key={v} className="flex min-h-[44px] cursor-pointer items-center gap-2">
                <input type="radio" name={q.name} value={v} defaultChecked={q.def === v} required />
                <span className="capitalize">{v}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <ErrorNote error={state.error} />
      <SubmitButton className="w-full sm:w-auto" testId="workauth-submit">{submitLabel}</SubmitButton>
    </form>
  );
}
