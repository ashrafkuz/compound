import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { INDUSTRIES, PROGRAM_TYPES } from "@plug/core";
import { withUser } from "@plug/db";
import { firms, resumes, studentProfiles } from "@plug/db/schema";
import { Badge, buttonClasses } from "@plug/ui";
import { requireUser } from "@/lib/session";
import { studentContext, previewFor } from "@/lib/student";
import { getEntitlements } from "@/lib/entitlements-db";
import { canUseFrequency, canUseLevel } from "@/lib/entitlements";
import { consentedLevel, SMS_CONSENT_TEXT } from "@/lib/consent";
import { INDUSTRY_LABEL, PROGRAM_TYPE_LABEL } from "@/lib/tracker";
import { OnboardingProgress, STEP_TITLES } from "@/components/onboarding/progress";
import { ResumeUpload } from "@/components/onboarding/resume-upload";
import { ParsedResumeEditor } from "@/components/onboarding/parsed-resume";
import { BasicsForm } from "@/components/onboarding/basics-form";
import { WorkAuthForm } from "@/components/onboarding/workauth-form";
import { VoiceForm } from "@/components/onboarding/voice-form";
import { FinishForm } from "@/components/onboarding/finish-form";
import { EligibilityForm } from "@/components/onboarding/eligibility-form";
import { FirmPicker } from "@/components/firm-picker";
import { SubmitButton } from "@/components/submit-button";
import { TrackOnMount } from "@/components/analytics";
import { saveWantsAction } from "@/app/actions/onboarding";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up Plug" };

function Skip({ step }: { step: number }) {
  return (
    <Link href={step >= 7 ? "/feed" : `/onboarding/${step + 1}`} className={buttonClasses("ghost", "md")} data-testid="skip">
      Skip for now
    </Link>
  );
}

export default async function OnboardingStep({ params, searchParams }: { params: Promise<{ step: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { step: raw } = await params;
  const sp = await searchParams;
  const step = Number(raw);
  if (!Number.isInteger(step) || step < 1 || step > 7) notFound();
  const user = await requireUser(`/onboarding/${step}`);
  const ctx = await studentContext(user.userId);
  if (!ctx) redirect("/login");

  // Resume is the one step that can't be skipped.
  if (step > 1 && !ctx.resume) redirect("/onboarding/1?need=resume");

  const doneStep = sp.done ? Number(sp.done) : null;
  const header = (
    <div className="space-y-4 py-4">
      <OnboardingProgress step={step} />
      {doneStep ? <TrackOnMount event="onboarding_step_completed" props={{ step: doneStep }} /> : null}
      {sp.welcome === "new" ? <TrackOnMount event="email_verified" identify={user.userId} /> : null}
    </div>
  );

  if (step === 1) {
    const [master] = await withUser(user.userId, (tx) => tx.select().from(resumes).where(and(eq(resumes.userId, user.userId), eq(resumes.isMaster, true))));
    return (
      <>
        {header}
        <h1 className="display text-4xl">Start with your resume</h1>
        <p className="mt-2 text-muted">Plug reads it once, you fix anything it got wrong, and it uploads the original file to applications.</p>
        {sp.need ? <p role="alert" className="mt-3 text-sm font-medium text-bad">Plug needs your resume before anything else.</p> : null}
        {sp.via ? <TrackOnMount event="resume_parsed" props={{ via: sp.via }} /> : null}
        <div className="mt-6 space-y-8">
          {master?.parsed && (sp.review || !master.approvedAt) ? (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold">Here&apos;s what Plug read</h2>
                <Badge tone="gray">{master.filename}</Badge>
              </div>
              {sp.thin ? <p className="text-sm text-muted">Plug couldn&apos;t read much from this file. Fill in what&apos;s missing below.</p> : <p className="text-sm text-muted">Check it over. Plug only writes from what&apos;s here.</p>}
              <ParsedResumeEditor parsed={master.parsed} />
            </section>
          ) : master?.approvedAt ? (
            <div className="flex flex-wrap items-center gap-3 rounded-[20px] border border-line bg-card p-4">
              <span className="flex-1">Using <strong>{master.filename}</strong>.</span>
              <Link href="/onboarding/1?review=1" className={buttonClasses("secondary", "sm")}>Edit what Plug read</Link>
              <Link href="/onboarding/2" className={buttonClasses("primary", "sm")}>Continue</Link>
            </div>
          ) : null}
          <ResumeUpload hasResume={Boolean(master)} />
        </div>
      </>
    );
  }

  if (step === 2) {
    const p = ctx.profile;
    return (
      <>
        {header}
        <h1 className="display text-4xl">The basics</h1>
        <p className="mt-2 text-muted">Class year and graduation date decide most of what you qualify for.</p>
        <div className="mt-6"><BasicsForm d={{
          firstName: p.firstName, lastName: p.lastName, preferredName: p.preferredName ?? "", phone: p.phone ?? "", school: p.school, classYear: p.classYear,
          gradMonth: p.gradMonth, gradYear: p.gradYear, majors: p.majors.join(", "), minors: p.minors.join(", "), gpa: p.gpa != null ? String(p.gpa) : "",
          gpaShareMode: p.gpaShareMode, locationCity: p.locationCity ?? "", relocate: p.relocate, preferredCities: p.preferredCities.join(", "), timezone: p.timezone,
          linkedin: p.links.linkedin ?? "", github: p.links.github ?? "", website: p.links.website ?? "",
        }} /></div>
        <div className="mt-2"><Skip step={2} /></div>
      </>
    );
  }

  if (step === 3) {
    const [preview, firmRows] = await Promise.all([
      previewFor(user.userId),
      withUser(user.userId, (tx) => tx.select({ id: firms.id, name: firms.name }).from(firms).orderBy(asc(firms.name))),
    ]);
    const pr = ctx.preferences;
    return (
      <>
        {header}
        {preview.length ? (
          <section className="mb-6 rounded-[20px] bg-ink p-5 text-paper" data-testid="early-matches">
            <p className="text-sm text-paper/70">Plug already found</p>
            <p className="display text-4xl text-volt">{preview.length} programs you qualify for</p>
            <ul className="mt-3 space-y-2">
              {preview.slice(0, 3).map((m) => (
                <li key={m.program.id} className="rounded-[12px] bg-white/5 p-3">
                  <span className="font-semibold">{m.program.firmName}</span>: {m.program.title}
                </li>
              ))}
            </ul>
            <Link href="/feed" className="mt-3 inline-flex min-h-[44px] items-center text-sm font-semibold text-volt underline">See them all</Link>
          </section>
        ) : null}
        <h1 className="display text-4xl">What you want</h1>
        <p className="mt-2 text-muted">Pick as many as you like. Plug ranks these first.</p>
        <form action={saveWantsAction} className="mt-6 space-y-6">
          <fieldset>
            <legend className="mb-2 font-semibold">Industries</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {INDUSTRIES.map((i) => (
                <label key={i} className="flex min-h-[44px] cursor-pointer items-center gap-3"><input type="checkbox" name="industries" value={i} defaultChecked={pr.industries.includes(i)} />{INDUSTRY_LABEL[i]}</label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 font-semibold">Program types</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {PROGRAM_TYPES.map((t) => (
                <label key={t} className="flex min-h-[44px] cursor-pointer items-center gap-3"><input type="checkbox" name="programTypes" value={t} defaultChecked={pr.programTypes.includes(t)} />{PROGRAM_TYPE_LABEL[t]}</label>
              ))}
            </div>
          </fieldset>
          <FirmPicker name="priorityFirms" firms={firmRows} selected={pr.priorityFirms} label="Firms to prioritize" hint="Plug alerts you the moment these open." />
          <FirmPicker name="excludedFirms" firms={firmRows} selected={pr.excludedFirms} label="Never apply to" hint="Plug won't show or send anything for these." />
          <div className="flex flex-wrap gap-2">
            <SubmitButton testId="wants-submit">Save and continue</SubmitButton>
            <Skip step={3} />
          </div>
        </form>
      </>
    );
  }

  if (step === 4) {
    const el = ctx.eligibility;
    return (
      <>
        {header}
        <h1 className="display text-4xl">Eligibility and EEO</h1>
        <p className="mt-2 text-muted">All optional. Stored encrypted. Plug uses these for two things only: finding programs reserved for you, if you say so, and answering voluntary EEO questions the way you pick. The default for every EEO question is decline to answer. They never go to analytics and are never shared.</p>
        <div className="mt-6"><EligibilityForm e={el} /></div>
        <div className="mt-2"><Skip step={4} /></div>
      </>
    );
  }

  if (step === 5) {
    const wa = ctx.workAuth;
    return (
      <>
        {header}
        <h1 className="display text-4xl">Work authorization</h1>
        <p className="mt-2 text-muted">Applications ask this every time. Plug answers only from what you pick here, word for word, and never guesses. Plug won&apos;t send anything until this is filled in.</p>
        <div className="mt-6"><WorkAuthForm d={{ status: wa?.status ?? "", visaType: wa?.visaType ?? "", sponsorNow: wa ? (wa.needsSponsorshipNow ? "yes" : "no") : "", sponsorFuture: wa ? (wa.needsSponsorshipFuture ? "yes" : "no") : "" }} /></div>
        <div className="mt-2"><Skip step={5} /></div>
      </>
    );
  }

  if (step === 6) {
    return (
      <>
        {header}
        <h1 className="display text-4xl">Your voice</h1>
        <p className="mt-2 text-muted">Plug learns how you write so drafts sound like you on a good day. It never invents anything: every fact comes from your resume and these answers.</p>
        <div className="mt-6"><VoiceForm samples={ctx.writingSamples} interview={{ whyIndustry: ctx.interview.whyIndustry ?? "", ledSomething: ctx.interview.ledSomething ?? "", proudOf: ctx.interview.proudOf ?? "" }} /></div>
        <div className="mt-2"><Skip step={6} /></div>
      </>
    );
  }

  // step 7
  const ent = await getEntitlements(user.userId);
  const consented = await withUser(user.userId, (tx) => consentedLevel(tx, user.userId));
  const [prof] = await withUser(user.userId, (tx) => tx.select({ done: studentProfiles.onboardingCompletedAt }).from(studentProfiles).where(eq(studentProfiles.userId, user.userId)));
  const pr = ctx.preferences;
  return (
    <>
      {header}
      <h1 className="display text-4xl">How much should Plug do?</h1>
      <p className="mt-2 text-muted">You can change any of this later in Settings.</p>
      {!ctx.workAuth ? <p className="mt-3 rounded-[12px] border border-line bg-card p-3 text-sm">Heads up: Plug won&apos;t send anything until you <Link href="/onboarding/5" className="link">add your work authorization</Link>.</p> : null}
      <div className="mt-6">
        <FinishForm d={{
          level: canUseLevel(ent, pr.autopilotLevel) ? pr.autopilotLevel : 1, consented: prof?.done ? consented : null,
          allowedLevels: [0, 1, 2, 3].filter((l) => canUseLevel(ent, l)),
          allowedFrequencies: ["daily", "every_other_day", "twice_weekly", "weekly"].filter((f) => canUseFrequency(ent, f)),
          runFrequency: pr.runFrequency, digestTime: pr.digestTime, maxPerRun: pr.maxSubmissionsPerRun, quietUntil: pr.quietUntil ?? "",
          smsAllowed: ent.features.sms || ent.foundingEligible, smsConsentText: SMS_CONSENT_TEXT, founding: ent.foundingEligible,
        }} />
      </div>
      <p className="mt-6 text-sm text-muted">{STEP_TITLES.length} steps, done. Plug starts looking tonight.</p>
    </>
  );
}
