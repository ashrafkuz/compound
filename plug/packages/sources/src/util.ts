import { normalizeFirm, sha256 } from "@plug/core";

export function slugify(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function firmSlug(firmName: string) {
  return slugify(normalizeFirm(firmName) || firmName);
}

/** Strips cycle years and seasons so the key stays stable across cycles ("Summer 2027 Analyst" == "Summer 2028 Analyst"). */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/\b(summer|spring|fall|winter|autumn)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function programKeyFor(firmName: string, title: string) {
  return `${firmSlug(firmName)}:${slugify(normalizeTitle(title)) || "program"}`;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: "-", mdash: "-", hellip: "..." };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16));
    if (k.startsWith("#") && k !== "#39") return String.fromCodePoint(parseInt(k.slice(1), 10));
    return ENTITIES[k] ?? m;
  });
}

/** Cheap HTML to text for listing descriptions (Greenhouse sends entity-encoded HTML). */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  let s = html;
  if (/&lt;\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(s).replace(/[ \t ]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();
}

export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().filter((k) => (v as any)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify((v as any)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function hashOf(v: unknown): string {
  return sha256(stableStringify(v));
}

function tokens(s: string): Set<string> {
  return new Set(normalizeTitle(s).split(" ").filter((t) => t.length > 1 && !["intern", "internship", "program", "the", "and", "of"].includes(t)));
}

/** Same firm and a similar title (token Jaccard). Used for community-list coverage and found_first. */
export function sameListing(a: { firmName: string; title: string }, b: { firmName: string; title: string }): boolean {
  if (normalizeFirm(a.firmName) !== normalizeFirm(b.firmName)) return false;
  const ta = tokens(a.title);
  const tb = tokens(b.title);
  if (ta.size === 0 && tb.size === 0) return true;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter) >= 0.6;
}
