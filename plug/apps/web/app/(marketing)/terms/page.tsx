import type { Metadata } from "next";
import { Prose } from "@/components/marketing";

export const metadata: Metadata = { title: "Terms" };

export default function Terms() {
  return (
    <Prose>
      <h1>Terms</h1>
      <p>These are the short, plain terms for using Plug. A lawyer-reviewed version replaces them before public launch.</p>
      <h2>You&apos;re the applicant</h2>
      <p>Plug acts on your instructions. You choose an autopilot level, and Plug submits only what that level allows. You&apos;re responsible for the accuracy of your profile. Plug is responsible for not inventing anything about you.</p>
      <h2>Age</h2>
      <p>You need to be 18 or older to use Plug.</p>
      <h2>What Plug won&apos;t do</h2>
      <ul>
        <li>Make up experience, titles, numbers, skills or quotes.</li>
        <li>Answer work authorization, sponsorship or EEO questions any way other than exactly how you set them.</li>
        <li>Solve CAPTCHAs, take assessments, create employer accounts, or answer whether AI was used.</li>
        <li>Use a capped application slot without your OK, or apply twice to the same role.</li>
      </ul>
      <h2>Payments</h2>
      <p>Passes are one-time payments with no auto-renew. The Find-it-first guarantee: if a Season Pass doesn&apos;t surface at least 3 programs you qualify for that you hadn&apos;t seen, you can ask for a full refund.</p>
      <h2>Messages</h2>
      <p>Every email has an unsubscribe link. Texts are opt-in only; reply STOP to stop them.</p>
    </Prose>
  );
}
