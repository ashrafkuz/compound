import type { Metadata } from "next";

export const metadata: Metadata = { title: "FAQ" };

const QA: Array<[string, string]> = [
  ["Does Plug send applications without asking me?", "Only if you tell it to. Co-pilot, the default, drafts everything and waits for your tap. Autopilot lite and Full autopilot send on their own when every check passes, and Plug asks for your OK before you switch to them. Capped firms, account walls, CAPTCHAs, assessments and anything flagged always wait for you."],
  ["Will Plug make things up about me?", "No. Every claim in a drafted answer has to trace back to your resume, your intake or your interview answers. If the fact checker can't find support, the answer comes to you instead of being sent."],
  ["Who can see my demographic answers?", "Nobody. They're optional, encrypted, and used only to find programs reserved for you (if you opt in) and to answer voluntary EEO questions the way you choose. The default for every EEO question is decline to answer. They never go to analytics."],
  ["Does Plug promise interviews?", "No. Plug makes sure you hear about programs early and that every application is finished, accurate and sounds like you. What happens next is up to the firms."],
  ["Does Plug beat AI detectors?", "That's not what it's for. Plug writes from your real record in your voice so the answers are accurate and sound like you on a good day."],
  ["What if a portal needs an account?", "Plug never makes accounts for you. It marks the application Needs you, explains why, and hands you every answer pre-written so finishing takes a couple of minutes."],
  ["Do I need a .edu email?", "Yes. Plug is for college students, so sign-up needs your school email. We're starting with a few campuses."],
  ["How do I delete my data?", "Settings, then Delete my account. Everything, including files, is gone within 24 hours. You can export all of it first."],
  ["How old do I need to be?", "18 or older for now."],
];

export default function Faq() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-5 py-10">
      <h1 className="display text-5xl">FAQ</h1>
      <div className="space-y-3">
        {QA.map(([q, a]) => (
          <details key={q} className="group rounded-[20px] border border-line bg-card p-5">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-lg font-semibold">{q}</summary>
            <p className="mt-2 text-muted">{a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
