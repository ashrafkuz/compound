import { log } from "@plug/core";

export interface SentSms { to: string; body: string; id: string; provider: "twilio" | "log"; at: string }
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

const outbox: SentSms[] = [];
export function sentSms(): SentSms[] { return [...outbox]; }
export function clearSentSms() { outbox.length = 0; }

export class SmsNotOptedInError extends Error {
  constructor() { super("SMS is opt-in only: the student hasn't opted in"); }
}

/**
 * SMS via Twilio's REST API when TWILIO_* are set, else logs. Opt-in only (TCPA): callers must pass the
 * student's stored opt-in; without it nothing is sent. STOP/HELP are handled by Twilio's messaging service.
 */
export async function sendSms(to: string, body: string, opts: { optedIn: boolean; fetch?: FetchLike }): Promise<SentSms> {
  if (!opts?.optedIn) throw new SmsNotOptedInError();
  const at = new Date().toISOString();
  const text = body.replace(/—/g, ",").slice(0, 320);
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    const sent: SentSms = { to, body: text, id: `local_sms_${outbox.length + 1}`, provider: "log", at };
    outbox.push(sent);
    log.info("sms (not sent, Twilio not configured)", { to, body: text });
    return sent;
  }
  const f = opts.fetch ?? ((url, init) => fetch(url, init));
  const res = await f(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: from, Body: text }).toString(),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`twilio ${res.status}: ${raw.slice(0, 200)}`);
  const sent: SentSms = { to, body: text, id: (JSON.parse(raw) as { sid?: string }).sid ?? "unknown", provider: "twilio", at };
  outbox.push(sent);
  return sent;
}
