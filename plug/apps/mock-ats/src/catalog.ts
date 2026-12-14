// Deterministic job catalog for the mock ATS. Mirrors packages/db/src/seed.ts (same firm names, slugs,
// ATS-per-firm rotation, job ids 1000 to 1059 and titles) without touching the database, so the mock runs
// with nothing but `tsx apps/mock-ats/src/server.ts`. Firm names are fictional.
import { createHash } from "node:crypto";

export type MockAts = "greenhouse" | "lever" | "ashby";

export const FIRM_NAMES = [
  "Example Capital", "Northgate Partners", "Bluefin Advisory", "Harborview Securities", "Larkspur Consulting", "Meridian Strategy Group",
  "Copperline Tech", "Tidepool Labs", "Granite Peak Capital", "Saltmarsh Asset Management", "Redwood Ridge Ventures", "Quarry Hill Bank",
  "Brightwater Analytics", "Foxglove Software", "Ironbark Trading", "Juniper Lane Consulting", "Kestrel Data", "Lantern Street Partners",
  "Mosswood Fellowship Fund", "Oakline Scholars Foundation",
];
export const ATS_ROTATION: MockAts[] = ["greenhouse", "lever", "ashby"];
const TYPES = ["early_insight", "diversity", "sophomore_internship", "summer_internship", "fellowship", "case_competition", "scholarship", "research"] as const;
const TRACKS = ["finance_ib", "finance_st", "finance_am", "finance_pe_vc", "consulting", "tech_swe", "tech_pm", "tech_data"] as const;
const CITIES = ["New York, NY", "San Francisco, CA", "Chicago, IL", "Remote", "Los Angeles, CA", "Boston, MA"];

/** Fixed clock so listing output is byte-for-byte stable across runs. */
const EPOCH = Date.parse("2026-11-14T17:00:00Z");

export function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export interface MockFirm { index: number; name: string; slug: string; ats: MockAts }

export interface MockJob {
  id: string;
  k: number;
  firm: MockFirm;
  ats: MockAts;
  title: string;
  programType: string;
  track: string;
  location: string;
  department: string;
  postedAt: string;
  updatedAt: string;
  descriptionHtml: string;
  descriptionPlain: string;
  /** Present only in the seed catalog; synthesized jobs (unknown board or id) have `synthetic: true`. */
  synthetic: boolean;
}

export const FIRMS: MockFirm[] = FIRM_NAMES.map((name, index) => ({ index, name, slug: slugify(name), ats: ATS_ROTATION[index % 3]! }));

function titleCase(s: string) {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function describe(firmName: string, type: string, track: string, location: string) {
  const plainType = type.replace(/_/g, " ");
  const plainTrack = track.replace(/_/g, " ");
  const paras = [
    `${firmName} runs this synthetic ${plainType} for first and second year students interested in ${plainTrack}. It exists only to test Plug.`,
    `You will spend time with our teams in ${location}, work through a short case and meet people across the firm.`,
  ];
  const bullets = ["Currently enrolled in a bachelor's degree program", "Strong interest in the industry", "Graduating between 2028 and 2030"];
  const html = `${paras.map((p) => `<p>${p}</p>`).join("")}<h3>Who should apply</h3><ul>${bullets.map((b) => `<li>${b}</li>`).join("")}</ul>`;
  const plain = `${paras.join("\n\n")}\n\nWho should apply\n${bullets.map((b) => `- ${b}`).join("\n")}`;
  return { html, plain };
}

function makeJob(firm: MockFirm, k: number, j: number, synthetic: boolean): MockJob {
  const type = TYPES[((k % TYPES.length) + TYPES.length) % TYPES.length]!;
  const track = TRACKS[((k % TRACKS.length) + TRACKS.length) % TRACKS.length]!;
  const location = CITIES[((k % CITIES.length) + CITIES.length) % CITIES.length]!;
  const title = `${["Sophomore", "Early Insight", "Summer"][((j % 3) + 3) % 3]} ${titleCase(type)} (${track.split("_").pop()!.toUpperCase()})`;
  const d = describe(firm.name, type, track, location);
  const posted = new Date(EPOCH - (60 - (k % 60)) * 3_600_000 * 6);
  return {
    id: String(1000 + k), k, firm, ats: firm.ats, title, programType: type, track, location,
    department: track.startsWith("finance") ? "Finance" : track === "consulting" ? "Consulting" : "Technology",
    postedAt: posted.toISOString(), updatedAt: new Date(posted.getTime() + 86_400_000).toISOString(),
    descriptionHtml: d.html, descriptionPlain: d.plain, synthetic,
  };
}

let cache: MockJob[] | null = null;

/** The 60 seed jobs (ids 1000 to 1059), three per firm, same order as the seed. */
export function allJobs(): MockJob[] {
  if (cache) return cache;
  const out: MockJob[] = [];
  for (const firm of FIRMS) for (let j = 0; j < 3; j++) out.push(makeJob(firm, firm.index * 3 + j, j, false));
  cache = out;
  return out;
}

export function firmBySlug(slug: string): MockFirm | null {
  return FIRMS.find((f) => f.slug === slug) ?? null;
}

export function jobsForBoard(ats: MockAts, board: string): MockJob[] | null {
  const firm = firmBySlug(board);
  if (!firm || firm.ats !== ats) return null;
  return allJobs().filter((j) => j.firm.slug === board);
}

/**
 * Look up a job for an apply page. Lenient on purpose: any numeric id on any board renders a page, so tests can
 * hit blocker ids (ending 7, 8, 9) on any ATS. Seed jobs keep their seed title; others are synthesized.
 */
export function getJob(ats: MockAts, board: string, id: string): MockJob | null {
  if (!/^\d{1,9}$/.test(id) || !/^[a-z0-9-]{1,80}$/.test(board)) return null;
  const seeded = allJobs().find((j) => j.id === id && j.firm.slug === board && j.ats === ats);
  if (seeded) return seeded;
  const known = firmBySlug(board);
  const firm: MockFirm = { index: known?.index ?? 0, name: known?.name ?? titleCase(board.replace(/-/g, " ")), slug: board, ats };
  const k = Number(id) - 1000;
  return makeJob(firm, k, k, true);
}

/** Behaviour switches keyed off the job id (CONTRACTS.md). */
export function jobFeatures(id: string) {
  const n = Number(id);
  const last = id.slice(-1);
  return {
    captcha: last === "7",
    accountWall: last === "8",
    assessment: last === "9",
    /** Some forms ask whether AI was used. Plug never answers that one (docs/07 rule 6). */
    aiQuestion: n % 5 === 3,
  };
}

/** Stable ids that look like each ATS's real ids. */
export function stableHex(seed: string): string {
  return createHash("sha1").update(seed).digest("hex");
}
export function stableUuid(seed: string): string {
  const h = stableHex(seed);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export function stableNumber(seed: string, digits = 8): number {
  const n = parseInt(stableHex(seed).slice(0, 12), 16);
  const lo = 10 ** (digits - 1);
  return lo + (n % (9 * lo));
}
