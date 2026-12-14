/** Forecast text for recurring programs, from past cycles in program_cycles. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(d: Date): string {
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function relativeFromNow(target: Date, now = new Date()): string {
  const days = Math.round((target.getTime() - now.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 14) return `in ${days} days`;
  if (days < 60) return `in about ${Math.round(days / 7)} weeks`;
  return `in about ${Math.round(days / 30)} months`;
}

export interface CycleRow { cycle: string; openedAt: string | null; closedAt: string | null }

/**
 * "Opens in about 3 weeks (opened Jan 6 last year)". Uses the most recent past open date and projects it
 * forward a year at a time until it lands in the future. Returns null when there's no history.
 */
export function forecastText(cycles: CycleRow[], now = new Date(), knownOpensAt?: string | null): string | null {
  if (knownOpensAt) {
    const o = new Date(knownOpensAt);
    if (o > now) return `Opens ${shortDate(o)}, ${relativeFromNow(o, now)}`;
  }
  const past = cycles.filter((c) => c.openedAt && new Date(c.openedAt) <= now).sort((a, b) => (a.openedAt! < b.openedAt! ? 1 : -1));
  const last = past[0];
  if (!last) return null;
  const opened = new Date(last.openedAt!);
  const predicted = new Date(opened);
  while (predicted <= now) predicted.setUTCFullYear(predicted.getUTCFullYear() + 1);
  const yearsAgo = now.getUTCFullYear() - opened.getUTCFullYear();
  const when = yearsAgo <= 0 ? "this year" : yearsAgo === 1 ? "last year" : `in ${opened.getUTCFullYear()}`;
  return `Opens ${relativeFromNow(predicted, now)} (opened ${shortDate(opened)} ${when})`;
}
