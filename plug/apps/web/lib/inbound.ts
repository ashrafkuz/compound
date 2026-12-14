/** Inbound email payload parsing (Postmark and Resend shapes). Pure, unit-tested. */
export interface Parsed { to: string[]; from: string | null; subject: string | null; text: string | null }

export const addr = (s: unknown): string[] => {
  if (!s) return [];
  if (Array.isArray(s)) return s.flatMap(addr);
  if (typeof s === "object" && s && "Email" in s) return addr((s as { Email: unknown }).Email);
  if (typeof s === "object" && s && "email" in s) return addr((s as { email: unknown }).email);
  return String(s).split(",").map((x) => (x.match(/<([^>]+)>/)?.[1] ?? x).trim().toLowerCase()).filter(Boolean);
};

/** Accepts Postmark-style (From/To/Subject/TextBody) and Resend-style ({ type, data: { from, to, subject, text } }) payloads. */
export function parseInbound(body: Record<string, unknown>): Parsed {
  const d = (body.data && typeof body.data === "object" ? body.data : body) as Record<string, unknown>;
  const to = [...addr(d.OriginalRecipient), ...addr(d.ToFull), ...addr(d.To), ...addr(d.to), ...addr(d.Envelope && (d.Envelope as Record<string, unknown>).to)];
  const fromRaw = d.From ?? d.from ?? null;
  return {
    to: [...new Set(to)],
    from: fromRaw ? addr(fromRaw)[0] ?? String(fromRaw) : null,
    subject: (d.Subject ?? d.subject ?? null) as string | null,
    text: ((d.TextBody ?? d.text ?? d.StrippedTextReply ?? null) as string | null) ?? (typeof (d.HtmlBody ?? d.html) === "string" ? String(d.HtmlBody ?? d.html).replace(/<[^>]+>/g, " ") : null),
  };
}

