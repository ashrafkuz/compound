import type { Metadata } from "next";
import { AUTOPILOT_LEVELS } from "@plug/core/checks/autopilot";
import { SignupForm } from "@/components/signup-form";

export const metadata: Metadata = { title: "How it works" };

const STEPS = [
  { n: 1, title: "Set it up once", body: "Sign in with your school email, upload your resume, tell Plug what you want, and paste a few things you wrote. About 10 minutes. Plug shows your first matches after step 2." },
  { n: 2, title: "Plug looks every night", body: "It checks company job boards, early-program pages and scholarship lists, then drops anything you don't qualify for. Recurring programs get a forecast, like \"Opens in about 3 weeks (opened Jan 6 last year).\"" },
  { n: 3, title: "It drafts in your voice", body: "Each answer uses facts from your resume, your intake and your interview answers. A fact checker blocks anything it can't trace back to you, and a style checker strips the stuff that sounds like a chatbot." },
  { n: 4, title: "You review, Plug sends", body: "Swipe through the queue on your phone. Send, edit, skip, or never this firm. Every submission is saved with screenshots in your tracker." },
  { n: 5, title: "One email a day", body: "At 7:30am you get what's new, what was sent, what needs you and what closes this week. Forward recruiting emails to your Plug address and the tracker updates itself." },
];

export default function HowItWorks() {
  return (
    <div className="mx-auto max-w-3xl space-y-10 px-5 py-10">
      <h1 className="display text-5xl">How Plug works</h1>
      <ol className="space-y-4">
        {STEPS.map((s) => (
          <li key={s.n} className="flex gap-4 rounded-[20px] border border-line bg-card p-5">
            <span className="display flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-volt text-xl text-ink">{s.n}</span>
            <div>
              <h2 className="text-lg font-semibold">{s.title}</h2>
              <p className="text-muted">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <section className="space-y-3">
        <h2 className="display text-3xl">Pick how much Plug does on its own</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {AUTOPILOT_LEVELS.map((l) => (
            <div key={l.level} className="rounded-[20px] border border-line bg-card p-5">
              <p className="text-sm font-semibold text-muted">Level {l.level}</p>
              <p className="text-lg font-semibold">{l.name}</p>
              <p className="text-muted">{l.summary}</p>
            </div>
          ))}
        </div>
        <p className="text-muted">
          Whatever you pick, some things always wait for you: firms that cap how many times you can apply, portals that need an account or a CAPTCHA, assessments, anything asking whether you used AI, and anything the fact checker flags.
        </p>
      </section>
      <div className="max-w-md">
        <SignupForm />
      </div>
    </div>
  );
}
