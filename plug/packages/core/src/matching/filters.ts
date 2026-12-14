import type { EligibilityGroup, Program, StudentContext } from "../types";
import { normalizeFirm } from "../util";

export interface HardFilterResult {
  eligible: boolean;
  /** Reasons the student is definitely not eligible. */
  reasons: string[];
  /** Requirements we couldn't verify. Matching keeps these; auto-submit treats them as a fail. */
  unknowns: string[];
}

export interface HardFilterOptions {
  now?: Date;
  appliedRequisitions?: Set<string>; // `${firmId}:${requisitionId ?? programId}`
  appliedProgramIds?: Set<string>;
}

function ym(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function cityMatch(a: string, b: string) {
  const n = (s: string) => s.toLowerCase().split(",")[0]!.trim();
  return n(a) === n(b) || n(a).includes(n(b)) || n(b).includes(n(a));
}

export function studentGroups(ctx: StudentContext): Set<EligibilityGroup> {
  const g = new Set<EligibilityGroup>();
  g.add(`school:${ctx.profile.school.toLowerCase()}` as EligibilityGroup);
  const e = ctx.eligibility;
  if (!e || !e.useForMatching) return g;
  if (e.firstGen) g.add("first_gen");
  if (e.gender && /^(woman|female|non-?binary)/i.test(e.gender)) g.add("women");
  if (e.raceEthnicity?.some((r) => /black|african|hispanic|latin|native|indigenous|pacific islander|alaska/i.test(r))) g.add("urm");
  if (e.lgbtq) g.add("lgbtq");
  if (e.veteran) g.add("veteran");
  if (e.disability) g.add("disability");
  if (e.lowIncome) g.add("low_income");
  return g;
}

export function hardFilter(ctx: StudentContext, program: Program, opts: HardFilterOptions = {}): HardFilterResult {
  const reasons: string[] = [];
  const unknowns: string[] = [];
  const now = opts.now ?? new Date();
  const p = ctx.profile;

  if (program.status === "closed") reasons.push("closed");
  if (program.closesAt && !program.rolling && new Date(program.closesAt) < now) reasons.push("closed");

  const firmKey = normalizeFirm(program.firmName);
  const excluded = ctx.preferences.excludedFirms.map((f) => f.toLowerCase());
  if (excluded.includes(program.firmId.toLowerCase()) || excluded.map(normalizeFirm).includes(firmKey)) reasons.push("excluded_firm");

  const reqKey = `${program.firmId}:${program.requisitionId ?? program.id}`;
  if (opts.appliedRequisitions?.has(reqKey) || opts.appliedProgramIds?.has(program.id)) reasons.push("already_applied");

  // Class year
  if (program.classYears.length === 0) unknowns.push("class_year");
  else if (!program.classYears.includes(p.classYear)) reasons.push("class_year");

  // Graduation window
  if (program.gradWindow && (program.gradWindow.from || program.gradWindow.to)) {
    const g = ym(p.gradYear, p.gradMonth);
    if (program.gradWindow.from && g < program.gradWindow.from) reasons.push("grad_window");
    if (program.gradWindow.to && g > program.gradWindow.to) reasons.push("grad_window");
  }

  // Work authorization
  const wa = ctx.workAuth;
  if (program.workAuthRule === "unknown") unknowns.push("work_auth_rule");
  else if (program.workAuthRule !== "any") {
    if (!wa) unknowns.push("work_auth");
    else if (program.workAuthRule === "require_us_person" && !(wa.status === "us_citizen" || wa.status === "permanent_resident")) reasons.push("work_auth");
    else if (program.workAuthRule === "no_sponsorship" && (wa.needsSponsorshipNow || wa.needsSponsorshipFuture)) reasons.push("sponsorship");
  }

  // Location
  const locs = program.locations.filter(Boolean);
  const remote = locs.length === 0 || locs.some((l) => /remote|virtual|anywhere|multiple|various/i.test(l));
  if (!remote && !p.relocate) {
    const mine = [p.locationCity, ...p.preferredCities].filter(Boolean) as string[];
    if (mine.length === 0) unknowns.push("location");
    else if (!locs.some((l) => mine.some((m) => cityMatch(l, m)))) reasons.push("location");
  }

  // Reserved programs: student must match at least one group, and only if they opted in.
  if (program.eligibilityGroups.length > 0) {
    const mine = studentGroups(ctx);
    const ok = program.eligibilityGroups.some((g) => mine.has(g.toLowerCase() as EligibilityGroup) || mine.has(g));
    if (!ok) reasons.push("eligibility_group");
  }

  return { eligible: reasons.length === 0, reasons: [...new Set(reasons)], unknowns };
}

export interface PriorityInput { fit: number; closesAt?: string | null; priority: boolean; foundFirst: boolean; now?: Date }

/** Higher is more urgent. Deadline closeness, fit, priority firm, found-first. */
export function priorityScore(i: PriorityInput): number {
  const now = (i.now ?? new Date()).getTime();
  let deadline = 0;
  if (i.closesAt) {
    const days = (new Date(i.closesAt).getTime() - now) / 86_400_000;
    deadline = days <= 0 ? 0 : days <= 7 ? 40 : days <= 21 ? 25 : days <= 60 ? 10 : 0;
  }
  return deadline + i.fit * 0.5 + (i.priority ? 20 : 0) + (i.foundFirst ? 5 : 0);
}
