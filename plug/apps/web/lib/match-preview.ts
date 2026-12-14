/**
 * Deterministic first-look matches, shown before the worker's first run has scored anything
 * (onboarding after step 2, and the feed when there are no stored matches yet). Uses core's hard filters,
 * so nothing ineligible ever shows; the fit number is a rough heuristic until the LLM scores it.
 */
import { hardFilter, priorityScore, type Program, type StudentContext } from "@plug/core";
import { INDUSTRY_LABEL, PROGRAM_TYPE_LABEL } from "./tracker";

export interface PreviewMatch {
  program: Program;
  fit: number;
  reason: string;
  priority: number;
  unknowns: string[];
}

const YEAR = ["", "freshmen", "sophomores", "juniors", "seniors"];

export function previewFit(ctx: StudentContext, p: Program): { fit: number; reason: string } {
  let fit = 45;
  const bits: string[] = [];
  const wantsTrack = p.track && ctx.preferences.industries.includes(p.track);
  const wantsType = ctx.preferences.programTypes.includes(p.programType);
  if (wantsTrack) { fit += 20; bits.push(`it's ${INDUSTRY_LABEL[p.track!]?.toLowerCase() ?? "your field"}`); }
  if (wantsType) { fit += 15; bits.push(`you asked for ${PROGRAM_TYPE_LABEL[p.programType]?.toLowerCase() ?? "this type"}s`); }
  if (p.classYears.includes(ctx.profile.classYear)) { fit += 10; bits.push(`they take ${YEAR[ctx.profile.classYear] ?? "students in your year"}`); }
  const pri = ctx.preferences.priorityFirms.map((f) => f.toLowerCase());
  if (pri.includes(p.firmId.toLowerCase()) || pri.includes(p.firmName.toLowerCase())) { fit += 10; bits.push("it's on your priority list"); }
  if (!ctx.preferences.industries.length && !ctx.preferences.programTypes.length) fit = Math.max(fit, 55);
  const reason = bits.length ? `Fits because ${bits.slice(0, 2).join(" and ")}.` : "You qualify. Plug will score the fit on its first run.";
  return { fit: Math.min(95, fit), reason };
}

export function previewMatches(ctx: StudentContext, programs: Program[], opts: { now?: Date; appliedProgramIds?: Set<string>; limit?: number } = {}): PreviewMatch[] {
  const out: PreviewMatch[] = [];
  for (const p of programs) {
    if (p.status !== "live") continue;
    const r = hardFilter(ctx, p, { now: opts.now, appliedProgramIds: opts.appliedProgramIds });
    if (!r.eligible) continue;
    const { fit, reason } = previewFit(ctx, p);
    const priority = priorityScore({ fit, closesAt: p.closesAt, priority: false, foundFirst: p.foundFirst, now: opts.now });
    out.push({ program: p, fit, reason, priority, unknowns: r.unknowns });
  }
  out.sort((a, b) => b.priority - a.priority);
  return opts.limit ? out.slice(0, opts.limit) : out;
}
