// Evidence selection (docs/04 §1 step 3): 1 to 3 facts from the resume, intake and voice interview, each
// with a pointer to its source field, rotating away from facts used in the last 5 answers of the same type.
import type { QuestionType, StudentContext } from "@plug/core";
import { cleanOrg } from "./records";

export type FactKind = "experience" | "leadership" | "award" | "skills" | "education" | "interview" | "sample";

export interface EvidenceFact {
  fact: string;
  source: string;
  kind: FactKind;
  org?: string;
  title?: string;
  start?: string;
  /** groups facts from the same part of the student's life (e.g. one job) */
  group: string;
}

export interface HistoryItem {
  questionType: string;
  answer: string;
  evidenceSources: string[];
}

const STOP = new Set("a an the and or but of in on at to for by with from as is are was were be been it its this that these those you your yours we our us i me my what why how when where which who whom do did does have has had tell describe about time please explain share would could should can will any some more most other than then there their they them if into over under up out so not no yes one two give example".split(" "));
export const contentWords = (s: string) => (s.toLowerCase().match(/[a-z][a-z'-]+/g) ?? []).filter((w) => !STOP.has(w) && w.length > 2);

/** Sentences in a student's own writing that talk about where they come from. */
export const BACKGROUND_RE = /\b(?:grew up|grow up|growing up|my (?:family|parents|mom|mother|dad|father|grandparents?|grandmother|grandfather|uncle|aunt|siblings?|brother|sister|hometown|neighborhood|community|culture|heritage)|first[- ]gen(?:eration)?|immigra\w*|moved (?:here|to the (?:us|u\.s\.|united states))|where i(?:'m| am) from|my background|translat\w+ for|working-class|low-income|i was raised)\b/i;

export function backgroundMaterial(ctx: StudentContext): EvidenceFact[] {
  const out: EvidenceFact[] = [];
  const scan = (text: string | undefined, source: string, kind: FactKind) => {
    if (!text) return;
    if (BACKGROUND_RE.test(text)) out.push({ fact: text.trim(), source, kind, group: source });
  };
  ctx.writingSamples.forEach((s, i) => scan(s, `writingSamples[${i}]`, "sample"));
  scan(ctx.interview?.whyIndustry, "interview.whyIndustry", "interview");
  scan(ctx.interview?.proudOf, "interview.proudOf", "interview");
  scan(ctx.interview?.ledSomething, "interview.ledSomething", "interview");
  return out;
}

export function factPool(ctx: StudentContext): EvidenceFact[] {
  const pool: EvidenceFact[] = [];
  const r = ctx.resume;
  if (r) {
    r.experience.forEach((e, i) =>
      e.bullets.forEach((b, j) => pool.push({ fact: b, source: `resume.experience[${i}].bullets[${j}]`, kind: "experience", org: cleanOrg(e.org), title: e.title, start: e.start, group: `experience[${i}]` })),
    );
    r.leadership.forEach((e, i) =>
      e.bullets.forEach((b, j) => pool.push({ fact: b, source: `resume.leadership[${i}].bullets[${j}]`, kind: "leadership", org: cleanOrg(e.org), title: e.title, start: e.start, group: `leadership[${i}]` })),
    );
    r.awards.forEach((a, i) => pool.push({ fact: a, source: `resume.awards[${i}]`, kind: "award", group: `awards[${i}]` }));
    if (r.skills.length >= 2) pool.push({ fact: r.skills.slice(0, 2).join(" and "), source: "resume.skills", kind: "skills", group: "skills" });
  }
  const p = ctx.profile;
  if (p.majors.length) pool.push({ fact: `${p.majors[0]} at ${p.school}`, source: "profile.majors[0]", kind: "education", org: p.school, group: "education" });
  const iv = ctx.interview ?? {};
  if (iv.whyIndustry) pool.push({ fact: iv.whyIndustry, source: "interview.whyIndustry", kind: "interview", group: "interview.whyIndustry" });
  if (iv.ledSomething) pool.push({ fact: iv.ledSomething, source: "interview.ledSomething", kind: "interview", group: "interview.ledSomething" });
  if (iv.proudOf) pool.push({ fact: iv.proudOf, source: "interview.proudOf", kind: "interview", group: "interview.proudOf" });
  return pool;
}

interface TypePref {
  kinds: Partial<Record<FactKind, number>>;
  sources?: Record<string, number>;
  words?: RegExp;
  count: number;
}

const PREFS: Partial<Record<QuestionType, TypePref>> = {
  why_firm: { kinds: { interview: 1, leadership: 1.5, experience: 1 }, sources: { "interview.whyIndustry": 3 }, words: /\b(?:pitch|model|stock|invest|client|analy|built|research|deal)/i, count: 2 },
  why_role: { kinds: { interview: 1, leadership: 1.5, experience: 1 }, sources: { "interview.whyIndustry": 4 }, words: /\b(?:pitch|model|stock|invest|club|analy|built|research|code|data)/i, count: 2 },
  about_you: { kinds: { education: 2, experience: 1, leadership: 1, interview: 1, award: 1 }, sources: { "interview.proudOf": 2 }, count: 3 },
  leadership: { kinds: { leadership: 2, experience: 1, interview: 0.5 }, sources: { "interview.ledSomething": 4 }, words: /\b(?:led|lead|ran|managed|organized|founded|started|team|trained|recruited|president|captain|head)\b/i, count: 2 },
  teamwork: { kinds: { leadership: 1, experience: 1.5, interview: 0.5 }, sources: { "interview.ledSomething": 2 }, words: /\b(?:team|with|together|members|group|we|partner|crew|coordinated)\b/i, count: 2 },
  challenge: { kinds: { experience: 1.5, leadership: 1, interview: 1 }, sources: { "interview.ledSomething": 3 }, words: /\b(?:cut|fixed|reduced|problem|ran out|running out|kept|late|wrong|rebuilt|redid|improved|from \d+ to \d+)\b/i, count: 2 },
  project: { kinds: { leadership: 1, experience: 1, interview: 1, skills: 1 }, sources: { "interview.proudOf": 4 }, words: /\b(?:built|wrote|made|created|designed|model|app|script|scrape|analysis|code|python|excel|research|taught)\b/i, count: 2 },
  anything_else: { kinds: { award: 2, interview: 1, leadership: 1 }, sources: { "interview.proudOf": 3 }, count: 2 },
  other: { kinds: { experience: 1, leadership: 1, interview: 1, award: 0.5 }, count: 2 },
};

/**
 * Pick 1 to 3 facts for a question. Deterministic. Facts used in the last 5 answers of the same
 * question type are pushed to the back so 40 applications don't all tell the same story.
 */
export function selectEvidence(
  ctx: StudentContext,
  type: QuestionType,
  question: string,
  history: HistoryItem[] = [],
  opts: { max?: number } = {},
): EvidenceFact[] {
  if (type === "short_factual" || type === "ai_usage") return [];
  if (type === "diversity") return backgroundMaterial(ctx).slice(0, opts.max ?? 2);
  const pref = PREFS[type] ?? PREFS.other!;
  const recent = new Set(history.filter((h) => h.questionType === type).slice(-5).flatMap((h) => h.evidenceSources));
  const recentAny = new Set(history.slice(-5).flatMap((h) => h.evidenceSources));
  const qWords = new Set(contentWords(question));

  const scored = factPool(ctx).map((f, idx) => {
    let s = pref.kinds[f.kind] ?? 0;
    s += pref.sources?.[f.source] ?? 0;
    if (pref.words?.test(f.fact)) s += 1.5;
    if (/\d/.test(f.fact)) s += 0.5; // a number makes a result concrete
    for (const w of contentWords(f.fact)) if (qWords.has(w)) s += 0.75;
    if (recent.has(f.source)) s -= 10;
    else if (recentAny.has(f.source)) s -= 2.5;
    return { f, s, idx };
  });
  scored.sort((a, b) => b.s - a.s || a.idx - b.idx);

  const count = Math.min(opts.max ?? pref.count, 3);
  const picked: EvidenceFact[] = [];
  const groups = new Set<string>();
  // first pass: one fact per part of the student's life; second pass fills from anywhere
  for (const pass of [0, 1]) {
    for (const { f, s } of scored) {
      if (picked.length >= count) break;
      if (picked.includes(f)) continue;
      if (pass === 0 && groups.has(f.group)) continue;
      if (pass === 0 && s <= -5 && scored.some((x) => x.s > -5 && !picked.includes(x.f) && !groups.has(x.f.group))) continue;
      picked.push(f);
      groups.add(f.group);
    }
  }
  return picked.length ? picked : scored.slice(0, 1).map((x) => x.f);
}
