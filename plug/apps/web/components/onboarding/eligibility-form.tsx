import type { EligibilityPrivate } from "@plug/core";
import { saveEligibilityAction } from "@/app/actions/onboarding";
import { SubmitButton } from "../submit-button";
import { CheckRow } from "../form-bits";

const RACES = ["American Indian or Alaska Native", "Asian", "Black or African American", "Hispanic or Latino", "Native Hawaiian or Other Pacific Islander", "White", "Two or more races"];
const tri = (v: boolean | null | undefined) => (v === true ? "yes" : v === false ? "no" : "");

function YesNo({ name, value }: { name: string; value: string }) {
  return (
    <select name={name} defaultValue={value}>
      <option value="">Prefer not to say</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </select>
  );
}

function Mode({ field, value }: { field: string; value?: "answer" | "decline" }) {
  const v = value ?? "decline";
  return (
    <fieldset className="mt-2">
      <legend className="hint">When an application asks this as a voluntary EEO question:</legend>
      <div className="flex flex-wrap gap-x-6">
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="radio" name={`mode_${field}`} value="decline" defaultChecked={v === "decline"} />Decline to answer</label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="radio" name={`mode_${field}`} value="answer" defaultChecked={v === "answer"} />Answer with this</label>
      </div>
    </fieldset>
  );
}

function Block({ title, why, children }: { title: string; why: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[20px] border border-line bg-card p-4">
      <p className="font-semibold">{title}</p>
      <p className="hint mb-2">{why}</p>
      {children}
    </div>
  );
}

export function EligibilityForm({ e, redirectTo }: { e: EligibilityPrivate | null; redirectTo?: string }) {
  const m = e?.eeoAnswerMode ?? {};
  return (
    <form action={saveEligibilityAction} className="space-y-4">
      {redirectTo ? <input type="hidden" name="redirect" value={redirectTo} /> : null}
      <Block title="First-generation college student" why="Some programs are reserved for first-gen students. Not an EEO question, so Plug only uses it for matching.">
        <YesNo name="firstGen" value={tri(e?.firstGen)} />
      </Block>
      <Block title="Gender" why="Used for programs for women in finance, consulting and tech, and for EEO questions if you choose.">
        <select name="gender" defaultValue={e?.gender ?? ""}>
          <option value="">Prefer not to say</option>
          <option>Woman</option><option>Man</option><option>Non-binary</option><option>Another gender</option>
        </select>
        <Mode field="gender" value={m.gender} />
      </Block>
      <Block title="Race or ethnicity" why="Used for programs reserved for underrepresented students, and for EEO questions if you choose. Pick any that apply.">
        <div className="grid gap-x-4 sm:grid-cols-2">
          {RACES.map((r) => (
            <label key={r} className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" name="raceEthnicity" value={r} defaultChecked={e?.raceEthnicity?.includes(r)} />{r}</label>
          ))}
        </div>
        <Mode field="raceEthnicity" value={m.raceEthnicity} />
      </Block>
      <Block title="Veteran status" why="Some programs are for veterans. Also a standard EEO question.">
        <YesNo name="veteran" value={tri(e?.veteran)} />
        <Mode field="veteran" value={m.veteran} />
      </Block>
      <Block title="Disability" why="Some programs are for students with disabilities. Also a standard EEO question.">
        <YesNo name="disability" value={tri(e?.disability)} />
        <Mode field="disability" value={m.disability} />
      </Block>
      <Block title="LGBTQ+" why="Some programs are for LGBTQ+ students. A few applications ask this voluntarily.">
        <YesNo name="lgbtq" value={tri(e?.lgbtq)} />
        <Mode field="lgbtq" value={m.lgbtq} />
      </Block>
      <Block title="Pell Grant or low-income" why="Some scholarships and programs are for low-income students. Only used for matching.">
        <YesNo name="lowIncome" value={tri(e?.lowIncome)} />
      </Block>
      <div className="rounded-[20px] border-2 border-ink bg-card p-4">
        <CheckRow name="useForMatching" defaultChecked={e?.useForMatching ?? false} label="Use this to find programs reserved for me" hint="Off by default. With it off, Plug never uses these answers for matching." />
      </div>
      <SubmitButton testId="eligibility-submit">Save and continue</SubmitButton>
    </form>
  );
}
