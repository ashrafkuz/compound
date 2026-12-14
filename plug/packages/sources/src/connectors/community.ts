import { defaultFetcher, type PoliteFetcher } from "../fetcher";
import { decodeEntities } from "../util";

/**
 * Community internship lists (SimplifyJobs / Pitt CSC "Summer Internships" README) are used only for
 * coverage checks and the found_first badge, never as a source of truth. The list's license and
 * attribution are stored in the source config and shown wherever we cite it.
 */
export const SIMPLIFY_README_URL = "https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/README.md";

export const SIMPLIFY_ATTRIBUTION = {
  name: "Summer 2027 Tech Internships by Pitt CSC & Simplify",
  repo: "https://github.com/SimplifyJobs/Summer2027-Internships",
  license: "See the repository's LICENSE file; used for coverage checks only, with attribution",
};

export interface CommunityListing {
  firmName: string;
  title: string;
  url: string | null;
  locations: string[];
  category: string | null;
  closed: boolean;
  noSponsorship: boolean;
  requiresCitizenship: boolean;
  age: string | null;
}

function cleanUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(decodeEntities(u));
    for (const k of [...url.searchParams.keys()]) if (/^utm_|^ref$/i.test(k)) url.searchParams.delete(k);
    return url.toString();
  } catch {
    return null;
  }
}

function cellText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/\*\*/g, "").trim();
}

function flags(s: string) {
  return { closed: s.includes("🔒"), noSponsorship: s.includes("🛂"), requiresCitizenship: s.includes("🇺🇸") };
}

function stripFlags(s: string) {
  return s.replace(/[🔒🛂🇺🇸🔥🎓]/gu, "").replace(/\s+/g, " ").trim();
}

/** Parse both the current HTML-table format and the older Markdown pipe-table format. */
export function parseCommunityList(markdown: string): CommunityListing[] {
  const out: CommunityListing[] = [];
  let category: string | null = null;
  let lastFirm: string | null = null;

  const lines = markdown.split("\n");
  // HTML tables: walk headings and <tr> blocks in order.
  if (/<table>/i.test(markdown)) {
    const tokens = markdown.matchAll(/^##\s+(.+)$|<tr>([\s\S]*?)<\/tr>/gm);
    for (const t of tokens) {
      if (t[1]) {
        category = t[1].replace(/[^\p{L}\p{N}&,\s-]/gu, "").trim();
        lastFirm = null;
        continue;
      }
      const tds = [...(t[2] ?? "").matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]!);
      if (tds.length < 4) continue;
      const rawFirm = cellText(tds[0]!);
      const firm: string | null = rawFirm === "↳" ? lastFirm : stripFlags(rawFirm);
      if (!firm) continue;
      lastFirm = firm;
      const rowText = (t[2] ?? "");
      const href = tds[3]!.match(/href="([^"]+)"/)?.[1];
      out.push({
        firmName: firm,
        title: stripFlags(cellText(tds[1]!)),
        url: cleanUrl(href),
        locations: cellText(tds[2]!).split(/\n+/).map((s) => s.trim()).filter(Boolean),
        category,
        ...flags(rowText),
        age: tds[4] ? cellText(tds[4]) : null,
      });
    }
    return out;
  }

  // Markdown pipe tables: | Company | Role | Location | Application/Link | Date Posted |
  let inTable = false;
  for (const line of lines) {
    const h = line.match(/^##\s+(.+)$/);
    if (h) { category = h[1]!.trim(); lastFirm = null; continue; }
    if (!line.trim().startsWith("|")) { inTable = false; continue; }
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (/^company$/i.test(cells[0] ?? "")) { inTable = true; continue; }
    if (!inTable || /^-+$/.test((cells[0] ?? "").replace(/[:\s]/g, ""))) continue;
    if (cells.length < 4) continue;
    const rawFirm = cellText(cells[0]!.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"));
    const firm: string | null = rawFirm === "↳" ? lastFirm : stripFlags(rawFirm);
    if (!firm) continue;
    lastFirm = firm;
    const href = cells[3]!.match(/href="([^"]+)"/)?.[1] ?? cells[3]!.match(/\]\((https?:[^)\s]+)\)/)?.[1];
    out.push({
      firmName: firm,
      title: stripFlags(cellText(cells[1]!)),
      url: cleanUrl(href),
      locations: cellText(cells[2]!.replace(/<\/?details>|<summary>.*?<\/summary>/g, "")).split(/\n|<br>|;/).map((s) => s.trim()).filter(Boolean),
      category,
      ...flags(line),
      age: cells[4] ?? null,
    });
  }
  return out;
}

export async function fetchCommunityList(url: string = SIMPLIFY_README_URL, f: PoliteFetcher = defaultFetcher()): Promise<CommunityListing[]> {
  return parseCommunityList(await f.text(url));
}
