import type { ResumeParsed } from "@plug/core";
import { saveResumeAction } from "@/app/actions/onboarding";
import { SubmitButton } from "../submit-button";
import { Field } from "../form-bits";

function Entry({ prefix, i, e }: { prefix: string; i: number; e?: { org?: string; title?: string; start?: string; end?: string; bullets?: string[] } }) {
  return (
    <div className="space-y-3 rounded-[20px] border border-line bg-card p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Organization"><input type="text" name={`${prefix}.${i}.org`} defaultValue={e?.org ?? ""} /></Field>
        <Field label="Title"><input type="text" name={`${prefix}.${i}.title`} defaultValue={e?.title ?? ""} /></Field>
        <Field label="Start"><input type="text" name={`${prefix}.${i}.start`} defaultValue={e?.start ?? ""} placeholder="2025-06" /></Field>
        <Field label="End"><input type="text" name={`${prefix}.${i}.end`} defaultValue={e?.end ?? ""} placeholder="2026-08 or Present" /></Field>
      </div>
      <Field label="What you did (one per line)"><textarea name={`${prefix}.${i}.bullets`} rows={3} defaultValue={(e?.bullets ?? []).join("\n")} /></Field>
    </div>
  );
}

/** Editable view of the parsed resume. Every field round-trips through saveResumeAction. */
export function ParsedResumeEditor({ parsed }: { parsed: ResumeParsed }) {
  const edu = [...parsed.education, undefined];
  const exp = [...parsed.experience, undefined];
  const lead = [...parsed.leadership, undefined];
  return (
    <form action={saveResumeAction} className="space-y-6" data-testid="parsed-resume">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name"><input type="text" name="name" defaultValue={parsed.name ?? ""} data-testid="parsed-name" /></Field>
        <Field label="Email on resume"><input type="email" name="email" defaultValue={parsed.email ?? ""} /></Field>
        <Field label="Phone on resume"><input type="tel" name="phone" defaultValue={parsed.phone ?? ""} /></Field>
      </div>
      <section className="space-y-3">
        <h3 className="font-semibold">Education</h3>
        {edu.map((e, i) => (
          <div key={i} className="grid gap-3 rounded-[20px] border border-line bg-card p-4 sm:grid-cols-3">
            <Field label="School"><input type="text" name={`edu.${i}.school`} defaultValue={e?.school ?? ""} /></Field>
            <Field label="Degree"><input type="text" name={`edu.${i}.degree`} defaultValue={e?.degree ?? ""} /></Field>
            <Field label="Major"><input type="text" name={`edu.${i}.major`} defaultValue={e?.major ?? ""} /></Field>
            <Field label="Grad month"><input type="number" name={`edu.${i}.gradMonth`} min={1} max={12} defaultValue={e?.gradMonth ?? ""} /></Field>
            <Field label="Grad year"><input type="number" name={`edu.${i}.gradYear`} min={2020} max={2040} defaultValue={e?.gradYear ?? ""} /></Field>
            <Field label="GPA"><input type="text" inputMode="decimal" name={`edu.${i}.gpa`} defaultValue={e?.gpa ?? ""} /></Field>
          </div>
        ))}
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">Experience</h3>
        {exp.map((e, i) => <Entry key={i} prefix="exp" i={i} e={e} />)}
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">Leadership and activities</h3>
        {lead.map((e, i) => <Entry key={i} prefix="lead" i={i} e={e} />)}
      </section>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Skills (comma separated)"><textarea name="skills" rows={2} defaultValue={parsed.skills.join(", ")} /></Field>
        <Field label="Awards (one per line)"><textarea name="awards" rows={2} defaultValue={parsed.awards.join("\n")} /></Field>
      </div>
      <Field label="Links (one per line, Label | https://...)"><textarea name="links" rows={2} defaultValue={parsed.links.map((l) => `${l.label} | ${l.url}`).join("\n")} /></Field>
      <SubmitButton className="w-full sm:w-auto" testId="resume-save">Looks right, continue</SubmitButton>
    </form>
  );
}
