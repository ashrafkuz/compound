import type { StudentContext } from "@plug/core";

export interface CompletenessItem { key: string; label: string; done: boolean; href: string; why: string }

export function completeness(ctx: StudentContext | null): { percent: number; items: CompletenessItem[] } {
  const items: CompletenessItem[] = [
    { key: "resume", label: "Resume", done: Boolean(ctx?.resume), href: "/onboarding/1", why: "Plug uploads it and pulls facts from it." },
    { key: "basics", label: "Basics", done: Boolean(ctx?.profile.firstName && ctx.profile.school), href: "/onboarding/2", why: "Class year and grad date decide what you qualify for." },
    { key: "wants", label: "What you want", done: Boolean(ctx && (ctx.preferences.industries.length || ctx.preferences.programTypes.length)), href: "/onboarding/3", why: "So Plug ranks the right programs first." },
    { key: "work_auth", label: "Work authorization", done: Boolean(ctx?.workAuth), href: "/onboarding/5", why: "Required before Plug sends anything." },
    { key: "voice", label: "Your voice", done: ctx ? ctx.writingSamples.length >= 2 : false, href: "/onboarding/6", why: "Two or more samples make drafts sound like you." },
  ];
  const done = items.filter((i) => i.done).length;
  return { percent: Math.round((done / items.length) * 100), items };
}
