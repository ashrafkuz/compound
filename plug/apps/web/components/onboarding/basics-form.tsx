"use client";
import { useActionState, useEffect, useState } from "react";
import { saveBasicsAction, type StepState } from "@/app/actions/onboarding";
import { SubmitButton } from "../submit-button";
import { CheckRow, ErrorNote, Field, TextField } from "../form-bits";

export interface BasicsDefaults {
  firstName: string; lastName: string; preferredName: string; phone: string; school: string; classYear: number | null; gradMonth: number | null; gradYear: number | null;
  majors: string; minors: string; gpa: string; gpaShareMode: string; locationCity: string; relocate: boolean; preferredCities: string; timezone: string;
  linkedin: string; github: string; website: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function BasicsForm({ d, submitLabel = "Save and continue", redirectTo }: { d: BasicsDefaults; submitLabel?: string; redirectTo?: string }) {
  const [state, action] = useActionState<StepState, FormData>(saveBasicsAction, {});
  const [tz, setTz] = useState(d.timezone);
  useEffect(() => {
    if (!d.timezone || d.timezone === "America/Los_Angeles") {
      try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles"); } catch { /* keep default */ }
    }
  }, [d.timezone]);
  const year = new Date().getFullYear();
  return (
    <form action={action} className="space-y-5">
      {redirectTo ? <input type="hidden" name="redirect" value={redirectTo} /> : null}
      <input type="hidden" name="timezone" value={tz} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First name" name="firstName" defaultValue={d.firstName} autoComplete="given-name" required />
        <TextField label="Last name" name="lastName" defaultValue={d.lastName} autoComplete="family-name" />
        <TextField label="Preferred name (optional)" name="preferredName" defaultValue={d.preferredName} />
        <TextField label="Phone (optional)" name="phone" type="tel" defaultValue={d.phone} autoComplete="tel" hint="Applications ask for it. Stored encrypted." />
      </div>
      <TextField label="School" name="school" defaultValue={d.school} required />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Class year">
          <select name="classYear" defaultValue={d.classYear ?? 1} required>
            <option value={1}>Freshman</option><option value={2}>Sophomore</option><option value={3}>Junior</option><option value={4}>Senior</option><option value={5}>Fifth year or more</option>
          </select>
        </Field>
        <Field label="Graduation month">
          <select name="gradMonth" defaultValue={d.gradMonth ?? 5} required>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
        <Field label="Graduation year">
          <select name="gradYear" defaultValue={d.gradYear ?? year + 4} required>
            {Array.from({ length: 8 }, (_, i) => year - 1 + i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Major(s)" name="majors" defaultValue={d.majors} hint="Separate with commas." />
        <TextField label="Minor(s)" name="minors" defaultValue={d.minors} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="GPA (optional)" name="gpa" inputMode="decimal" defaultValue={d.gpa} placeholder="3.70" />
        <Field label="When should Plug share your GPA?">
          <select name="gpaShareMode" defaultValue={d.gpaShareMode || "if_asked"}>
            <option value="if_asked">Only if the application asks</option>
            <option value="always">Always</option>
            <option value="never">Never</option>
          </select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Where you live" name="locationCity" defaultValue={d.locationCity} placeholder="Berkeley, CA" />
        <TextField label="Cities you'd work in" name="preferredCities" defaultValue={d.preferredCities} placeholder="San Francisco, New York" />
      </div>
      <CheckRow name="relocate" defaultChecked={d.relocate} label="I'm open to relocating for the summer" />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="LinkedIn" name="link_linkedin" type="url" defaultValue={d.linkedin} placeholder="https://" />
        <TextField label="GitHub" name="link_github" type="url" defaultValue={d.github} placeholder="https://" />
        <TextField label="Website" name="link_website" type="url" defaultValue={d.website} placeholder="https://" />
      </div>
      <ErrorNote error={state.error} />
      <SubmitButton className="w-full sm:w-auto" testId="basics-submit">{submitLabel}</SubmitButton>
    </form>
  );
}
