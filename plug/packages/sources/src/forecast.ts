/**
 * Predict next cycle's open/close window from past cycles. Each date is expressed as a day offset from
 * Jan 1 of its cycle year (negative for programs that open in the autumn before), then averaged across
 * cycles (recent cycles weigh more) and re-applied to the next cycle year.
 */
export interface CycleDates { cycle: string; openedAt: string | null; closedAt: string | null }

const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function cycleStart(cycle: string): number | null {
  const y = Number(cycle.match(/(20\d\d)/)?.[1]);
  return y ? Date.UTC(y, 0, 1) : null;
}

function offset(date: string | null, cycle: string): number | null {
  const start = cycleStart(cycle);
  if (!date || start === null) return null;
  const t = new Date(date).getTime();
  return Number.isNaN(t) ? null : Math.round((t - start) / DAY);
}

function weightedMean(xs: Array<{ v: number; w: number }>): number | null {
  if (!xs.length) return null;
  const tw = xs.reduce((a, x) => a + x.w, 0);
  return Math.round(xs.reduce((a, x) => a + x.v * x.w, 0) / tw);
}

function fmt(iso: string) {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function forecastWindow(cycles: CycleDates[], nextCycle: string): { opensAt: string | null; closesAt: string | null; basis: string } | null {
  const nextStart = cycleStart(nextCycle);
  if (nextStart === null) return null;
  const past = cycles
    .filter((c) => (cycleStart(c.cycle) ?? Infinity) < nextStart)
    .sort((a, b) => (cycleStart(b.cycle) ?? 0) - (cycleStart(a.cycle) ?? 0));
  if (!past.length) return null;
  const opens: Array<{ v: number; w: number }> = [];
  const closes: Array<{ v: number; w: number }> = [];
  past.forEach((c, i) => {
    const w = 1 / (i + 1); // most recent cycle weighs most
    const o = offset(c.openedAt, c.cycle);
    const cl = offset(c.closedAt, c.cycle);
    if (o !== null) opens.push({ v: o, w });
    if (cl !== null) closes.push({ v: cl, w });
  });
  const o = weightedMean(opens);
  const cl = weightedMean(closes);
  if (o === null && cl === null) return null;
  const opensAt = o !== null ? new Date(nextStart + o * DAY).toISOString() : null;
  const closesAt = cl !== null ? new Date(nextStart + cl * DAY).toISOString() : null;

  const last = past[0]!;
  const lastLabel = Number(nextCycle.match(/(20\d\d)/)?.[1]) - Number(last.cycle.match(/(20\d\d)/)?.[1]) === 1 ? "last year" : `in the ${last.cycle} cycle`;
  let basis: string;
  if (past.length === 1 || opens.length + closes.length <= 2) {
    basis = last.openedAt ? `opened ${fmt(last.openedAt)} ${lastLabel}` : last.closedAt ? `closed ${fmt(last.closedAt)} ${lastLabel}` : `based on ${lastLabel}`;
  } else {
    basis = `based on ${past.length} past cycles${last.openedAt ? `; opened ${fmt(last.openedAt)} ${lastLabel}` : ""}`;
  }
  return { opensAt, closesAt, basis };
}

/** "Opens in about 3 weeks" style phrasing for the feed and digest. */
export function opensInWords(opensAt: string, now = new Date()): string {
  const days = Math.round((new Date(opensAt).getTime() - now.getTime()) / DAY);
  if (days <= 0) return "Should be open now";
  if (days === 1) return "Opens tomorrow";
  if (days < 7) return `Opens in about ${days} days`;
  if (days < 45) return `Opens in about ${Math.round(days / 7)} week${Math.round(days / 7) === 1 ? "" : "s"}`;
  return `Opens in about ${Math.round(days / 30)} months`;
}
