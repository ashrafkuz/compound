import { log } from "@plug/core";
import { unsubscribeUrl } from "./brand";

export interface OutgoingEmail { to: string; subject: string; html: string; text: string; tags?: Record<string, string> }
export interface SentEmail extends OutgoingEmail { id: string; provider: "resend" | "log"; at: string }

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

const outbox: SentEmail[] = [];
const MAX_OUTBOX = 200;

/** Last emails sent in this process (tests, local dev). Newest last. */
export function sentEmails(): SentEmail[] {
  return [...outbox];
}

export function clearSentEmails() {
  outbox.length = 0;
}

/**
 * Resend REST API (POST https://api.resend.com/emails) when RESEND_API_KEY is set; otherwise logs and keeps
 * the message in memory. Every email carries List-Unsubscribe (CAN-SPAM; templates also show the link and address).
 */
export async function sendEmail(email: OutgoingEmail, opts: { fetch?: FetchLike } = {}): Promise<SentEmail> {
  const at = new Date().toISOString();
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    const sent: SentEmail = { ...email, id: `local_${outbox.length + 1}_${Date.now()}`, provider: "log", at };
    outbox.push(sent);
    if (outbox.length > MAX_OUTBOX) outbox.shift();
    log.info("email (not sent, no RESEND_API_KEY)", { to: email.to, subject: email.subject });
    return sent;
  }
  const f = opts.fetch ?? ((url, init) => fetch(url, init));
  const res = await f("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "Plug <hi@plug.example>",
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: { "List-Unsubscribe": `<${unsubscribeUrl()}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      tags: Object.entries(email.tags ?? {}).map(([name, value]) => ({ name, value })),
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`resend ${res.status}: ${body.slice(0, 200)}`);
  const id = (JSON.parse(body) as { id?: string }).id ?? "unknown";
  const sent: SentEmail = { ...email, id, provider: "resend", at };
  outbox.push(sent);
  if (outbox.length > MAX_OUTBOX) outbox.shift();
  return sent;
}
