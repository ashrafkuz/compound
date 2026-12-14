/** Redact emails, phones and anything under sensitive keys before logging. */
const SENSITIVE_KEYS = /^(email|phone|gender|race|raceEthnicity|veteran|disability|lgbtq|firstGen|lowIncome|eligibility|workAuth|visaType|gpa)$/i;

export function redact(value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      .replace(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, "[phone]");
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE_KEYS.test(k) ? "[redacted]" : redact(v);
    return out;
  }
  return value;
}

export const log = {
  info: (msg: string, data?: unknown) => console.log(JSON.stringify({ level: "info", msg, ...(data ? { data: redact(data) } : {}) })),
  warn: (msg: string, data?: unknown) => console.warn(JSON.stringify({ level: "warn", msg, ...(data ? { data: redact(data) } : {}) })),
  error: (msg: string, data?: unknown) => console.error(JSON.stringify({ level: "error", msg, ...(data ? { data: redact(data) } : {}) })),
};

export function normalizeFirm(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(inc|llc|lp|co|corp|corporation|group|the)\b/g, "").trim().replace(/\s+/g, " ");
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Current recruiting cycle label, e.g. "2027" for programs whose internships run in summer 2027. */
export function cycleFor(date: Date = new Date()): string {
  // Recruiting for summer Y mostly happens from ~June of Y-1 through spring of Y.
  const y = date.getUTCFullYear();
  return String(date.getUTCMonth() >= 5 ? y + 1 : y);
}

export function wordCount(s: string): number {
  return s.trim() ? s.trim().split(/\s+/).length : 0;
}
