import type { Metadata } from "next";
import { Prose } from "@/components/marketing";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  return (
    <Prose>
      <h1>Privacy</h1>
      <p>Plain version: Plug collects what it needs to find programs and fill applications for you, and nothing else. We never sell your data.</p>
      <h2>What we collect</h2>
      <ul>
        <li>Your school email, resume, profile and preferences.</li>
        <li>Things you wrote that you give us, and your voice interview answers.</li>
        <li>Optional eligibility and EEO answers. These are encrypted and used only to find programs reserved for you (if you opt in) and to answer voluntary EEO questions the way you choose.</li>
        <li>Work authorization, encrypted, used word for word on applications.</li>
        <li>Every application Plug drafts or sends, with screenshots.</li>
      </ul>
      <h2>What we never do</h2>
      <ul>
        <li>Sell or share your data.</li>
        <li>Send eligibility, work authorization, phone or email to analytics.</li>
        <li>Let AI providers train on your data. We send them only the fields a task needs.</li>
      </ul>
      <h2>How long we keep things</h2>
      <ul>
        <li>Screenshots: 1 year. Forwarded recruiting emails: 90 days. Logs: 30 days.</li>
        <li>Everything else until you delete your account.</li>
      </ul>
      <h2>Your controls</h2>
      <p>Export everything as a file, or delete your account with one tap in Settings. Deletion finishes within 24 hours, including files and copies held by services we use.</p>
      <h2>Contact</h2>
      <p>{process.env.POSTAL_ADDRESS || "Plug, Berkeley, CA"}</p>
    </Prose>
  );
}
