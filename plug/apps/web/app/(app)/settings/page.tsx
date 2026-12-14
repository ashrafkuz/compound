import type { Metadata } from "next";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { env } from "@plug/core";
import { withUser } from "@plug/db";
import { firms } from "@plug/db/schema";
import { buttonClasses } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { studentContext } from "@/lib/student";
import { getEntitlements } from "@/lib/entitlements-db";
import { canUseFrequency, canUseLevel } from "@/lib/entitlements";
import { consentedLevel, SMS_CONSENT_TEXT } from "@/lib/consent";
import { completeness } from "@/lib/completeness";
import { calendarUrl } from "@/lib/auth";
import { AutopilotForm, DeleteForm, PreferencesForm } from "@/components/settings/forms";
import { BasicsForm } from "@/components/onboarding/basics-form";
import { WorkAuthForm } from "@/components/onboarding/workauth-form";
import { EligibilityForm } from "@/components/onboarding/eligibility-form";
import { FirmPicker } from "@/components/firm-picker";
import { SubmitButton } from "@/components/submit-button";
import { saveWantsAction } from "@/app/actions/onboarding";
import { quietModeAction } from "@/app/actions/settings";
import { INDUSTRY_LABEL, PROGRAM_TYPE_LABEL } from "@/lib/tracker";
import { INDUSTRIES, PROGRAM_TYPES } from "@plug/core";

export const metadata: Metadata = { title: "Settings" };

function Section({ id, title, children, hint }: { id?: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-3 rounded-[20px] border border-line bg-card p-5">
      <h2 className="text-xl font-semibold">{title}</h2>
      {hint ? <p className="hint">{hint}</p> : null}
      {children}
    </section>
  );
}

function Collapsible({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="rounded-[20px] border border-line bg-card p-5">
      <summary className="flex min-h-[44px] cursor-pointer items-center text-xl font-semibold">{title}</summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const user = await requireUser("/settings");
  const sp = await searchParams;
  const [ctx, ent] = await Promise.all([studentContext(user.userId), getEntitlements(user.userId)]);
  if (!ctx) return null;
  const { consented, firmRows } = await withUser(user.userId, async (tx) => ({
    consented: await consentedLevel(tx, user.userId),
    firmRows: await tx.select({ id: firms.id, name: firms.name }).from(firms).orderBy(asc(firms.name)),
  }));
  const pr = ctx.preferences;
  const p = ctx.profile;
  const comp = completeness(ctx);
  const alias = user.handle ? `${user.handle}@${env.inboundDomain}` : null;
  const referral = user.handle ? `${env.appUrl.replace(/\/$/, "")}/r/${user.handle}` : null;
  const quiet = pr.quietUntil && new Date(pr.quietUntil) >= new Date(new Date().toISOString().slice(0, 10));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="display text-4xl">Settings</h1>
        {sp.saved ? <p role="status" className="mt-1 text-sm font-medium text-ok">Saved.</p> : null}
      </div>

      {comp.percent < 100 ? (
        <Section title={`Your profile is ${comp.percent}% done`} hint="What Plug still needs:">
          <ul className="space-y-1">
            {comp.items.filter((i) => !i.done).map((i) => (
              <li key={i.key}><Link href={i.href} className="link font-medium">{i.label}</Link> <span className="text-muted">{i.why}</span></li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section id="autopilot" title="Autopilot">
        <AutopilotForm current={pr.autopilotLevel} consented={consented} allowed={[0, 1, 2, 3].filter((l) => canUseLevel(ent, l))} />
      </Section>

      <Section id="quiet" title="Quiet mode" hint="Exams coming up? Plug stops sending and keeps looking.">
        <p>{quiet ? `Quiet until ${pr.quietUntil}.` : "Off."}</p>
        <form action={quietModeAction} className="flex flex-wrap gap-2">
          {[7, 14].map((d) => <button key={d} name="days" value={d} className={buttonClasses("secondary", "sm")}>Pause {d} days</button>)}
          {quiet ? <button name="days" value={0} className={buttonClasses("ghost", "sm")}>Turn off</button> : null}
        </form>
      </Section>

      <Section id="schedule" title="Schedule and digest">
        <PreferencesForm d={{
          runFrequency: pr.runFrequency, allowedFrequencies: ["daily", "every_other_day", "twice_weekly", "weekly"].filter((f) => canUseFrequency(ent, f)), digestChannel: pr.digestChannel,
          digestTime: pr.digestTime, maxPerRun: pr.maxSubmissionsPerRun, quietUntil: pr.quietUntil ?? "", showLowFit: pr.showLowFit, smsAllowed: ent.features.sms,
          smsOn: pr.digestChannel === "email_sms", smsConsentText: SMS_CONSENT_TEXT,
        }} />
      </Section>

      <Section id="forwarding" title="Your forwarding address" hint="Forward recruiting emails here and Plug moves your tracker cards for you.">
        {alias ? <p className="rounded-[12px] bg-ink p-3 font-mono text-sm text-volt" data-testid="forwarding-address">{alias}</p> : null}
        <ol className="ml-5 list-decimal space-y-1 text-sm">
          <li>In Gmail, open Settings, then Forwarding and POP/IMAP, and add the address above. Gmail sends a confirmation code; Plug places it in your tracker tray.</li>
          <li>Create a filter: Search for <code>from:(greenhouse.io OR lever.co OR ashbyhq.com OR myworkday.com) OR subject:(application OR interview OR assessment)</code>.</li>
          <li>Choose Forward it to your Plug address. Leave Skip the Inbox unchecked so you still see everything.</li>
        </ol>
      </Section>

      <Section title="Calendar and referrals">
        {ent.features.calendarFeed ? (
          <p className="text-sm">Calendar feed (deadlines, open dates, interviews): <a className="link break-all" href={calendarUrl(user.userId).replace(/^https?:/, "webcal:")}>Subscribe</a>. Keep this link private.</p>
        ) : <p className="text-sm text-muted">The calendar feed comes with a Season Pass.</p>}
        {referral ? <p className="text-sm">Your referral link: <span className="break-all font-mono">{referral}</span>. When a friend finishes setup, you both get 7 extra days.</p> : null}
      </Section>

      <Collapsible title="Profile basics">
        <BasicsForm redirectTo="settings" submitLabel="Save" d={{
          firstName: p.firstName, lastName: p.lastName, preferredName: p.preferredName ?? "", phone: p.phone ?? "", school: p.school, classYear: p.classYear, gradMonth: p.gradMonth, gradYear: p.gradYear,
          majors: p.majors.join(", "), minors: p.minors.join(", "), gpa: p.gpa != null ? String(p.gpa) : "", gpaShareMode: p.gpaShareMode, locationCity: p.locationCity ?? "", relocate: p.relocate,
          preferredCities: p.preferredCities.join(", "), timezone: p.timezone, linkedin: p.links.linkedin ?? "", github: p.links.github ?? "", website: p.links.website ?? "",
        }} />
      </Collapsible>

      <Collapsible title="What you want">
        <form action={saveWantsAction} className="space-y-5">
          <input type="hidden" name="redirect" value="settings" />
          <fieldset><legend className="mb-2 font-semibold">Industries</legend><div className="grid gap-1 sm:grid-cols-2">{INDUSTRIES.map((i) => <label key={i} className="flex min-h-[44px] items-center gap-3"><input type="checkbox" name="industries" value={i} defaultChecked={pr.industries.includes(i)} />{INDUSTRY_LABEL[i]}</label>)}</div></fieldset>
          <fieldset><legend className="mb-2 font-semibold">Program types</legend><div className="grid gap-1 sm:grid-cols-2">{PROGRAM_TYPES.map((t) => <label key={t} className="flex min-h-[44px] items-center gap-3"><input type="checkbox" name="programTypes" value={t} defaultChecked={pr.programTypes.includes(t)} />{PROGRAM_TYPE_LABEL[t]}</label>)}</div></fieldset>
          <FirmPicker name="priorityFirms" firms={firmRows} selected={pr.priorityFirms} label="Firms to prioritize" />
          <FirmPicker name="excludedFirms" firms={firmRows} selected={pr.excludedFirms} label="Never apply to" />
          <SubmitButton>Save</SubmitButton>
        </form>
      </Collapsible>

      <Collapsible title="Work authorization">
        <WorkAuthForm redirectTo="settings" submitLabel="Save" d={{ status: ctx.workAuth?.status ?? "", visaType: ctx.workAuth?.visaType ?? "", sponsorNow: ctx.workAuth ? (ctx.workAuth.needsSponsorshipNow ? "yes" : "no") : "", sponsorFuture: ctx.workAuth ? (ctx.workAuth.needsSponsorshipFuture ? "yes" : "no") : "" }} />
      </Collapsible>

      <Collapsible title="Eligibility and EEO">
        <EligibilityForm e={ctx.eligibility} redirectTo="settings" />
      </Collapsible>

      <Section title="Your data" hint="Download everything Plug has about you, including your files.">
        <a href="/api/export/me" className={buttonClasses("secondary", "md")} data-testid="export-me">Download my data</a>
      </Section>

      <Section title="Delete my account" hint="Everything, including files, is gone within 24 hours. You'll be signed out right away.">
        <DeleteForm />
      </Section>
    </div>
  );
}
