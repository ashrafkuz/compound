import { z } from "zod/v4";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
import {
  getLlm, INDUSTRIES, PROGRAM_TYPES, type CostMeter, type EligibilityGroup, type Industry, type LlmClient, type ProgramType,
} from "@plug/core";
import type { ProgramDraft } from "./types";
import { programKeyFor } from "./util";

export interface PageContent {
  url: string;
  pageTitle: string;
  siteName: string | null;
  text: string;
  headings: Array<{ level: number; text: string; following: string }>;
  links: Array<{ text: string; href: string }>;
}

/** linkedom + Readability: the readable text, headings with the text under each, and links. */
export function readPage(url: string, html: string): PageContent {
  const { document } = parseHTML(html);
  const pageTitle = (document.querySelector("title")?.textContent ?? "").trim();
  const siteName = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content") ?? null;

  const links: PageContent["links"] = [];
  for (const a of Array.from(document.querySelectorAll("a[href]")) as any[]) {
    const href = a.getAttribute("href");
    const text = (a.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!href || !text || href.startsWith("#") || href.startsWith("javascript:")) continue;
    try { links.push({ text, href: new URL(href, url).toString() }); } catch { /* skip bad href */ }
  }

  const headings: PageContent["headings"] = [];
  for (const h of Array.from(document.querySelectorAll("h1, h2, h3, h4")) as any[]) {
    const level = Number(String(h.tagName).slice(1));
    let following = "";
    let n = h.nextElementSibling;
    while (n && !/^H[1-4]$/.test(n.tagName) && following.length < 1500) {
      following += " " + (n.textContent ?? "");
      n = n.nextElementSibling;
    }
    headings.push({ level, text: (h.textContent ?? "").replace(/\s+/g, " ").trim(), following: following.replace(/\s+/g, " ").trim() });
  }

  let text: string;
  try {
    // Readability mutates the document, so run it last.
    const article = new Readability(document as any).parse();
    text = (article?.textContent ?? "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  } catch {
    text = "";
  }
  if (!text) text = (document.body?.textContent ?? "").replace(/\s+/g, " ").trim();
  return { url, pageTitle, siteName, text: text.slice(0, 20_000), headings, links: links.slice(0, 200) };
}

export const ExtractSchema = z.object({
  programs: z.array(z.object({
    firmName: z.string(),
    title: z.string(),
    programType: z.enum(PROGRAM_TYPES as [ProgramType, ...ProgramType[]]),
    track: z.enum(INDUSTRIES as [Industry, ...Industry[]]).nullable(),
    locations: z.array(z.string()),
    classYears: z.array(z.number().int().min(1).max(4)),
    eligibilityGroups: z.array(z.string()),
    workAuthRule: z.enum(["any", "no_sponsorship", "require_us_person", "unknown"]),
    opensAt: z.string().nullable(),
    closesAt: z.string().nullable(),
    rolling: z.boolean(),
    applyUrl: z.string().nullable(),
    description: z.string().nullable(),
    confidence: z.number().min(0).max(1),
  })),
});
export type ExtractOutput = z.infer<typeof ExtractSchema>;

const SYSTEM = `You extract early-career programs for US college students from a company's careers or program page.
Return one record per distinct program (insight days, sophomore or diversity programs, internships, fellowships,
scholarships, case competitions). Use only facts stated on the page. Dates as ISO 8601 (YYYY-MM-DD) or null.
Class years: 1 = freshman ... 4 = senior. Eligibility groups only when the page says the program is reserved for them
(first_gen, women, urm, lgbtq, veteran, disability, low_income). Confidence reflects how clearly the page states each field.`;

export async function extractFromPage(url: string, html: string, llm?: LlmClient, opts: { firmName?: string; meter?: CostMeter } = {}): Promise<ProgramDraft[]> {
  const page = readPage(url, html);
  const input = { ...page, firmName: opts.firmName ?? page.siteName ?? null };
  const client = llm ?? getLlm();
  const { data, usage } = await client.json({
    task: "sources.extractPage", tier: "fast", system: SYSTEM, cacheSystem: true, schema: ExtractSchema, input, maxTokens: 4000,
    prompt: `Page URL: ${url}\nTitle: ${page.pageTitle}\nFirm: ${input.firmName ?? "unknown"}\n\nHeadings:\n${page.headings.map((h) => `${"#".repeat(h.level)} ${h.text}`).join("\n")}\n\nText:\n${page.text.slice(0, 12_000)}\n\nLinks:\n${page.links.slice(0, 60).map((l) => `- ${l.text}: ${l.href}`).join("\n")}`,
  });
  opts.meter?.add(usage);
  return data.programs.map((p) => {
    const firmName = opts.firmName ?? p.firmName;
    return {
      firmName, programKey: programKeyFor(firmName, p.title), title: p.title, programType: p.programType, track: p.track,
      locations: p.locations, classYears: p.classYears, gradWindow: null,
      eligibilityGroups: p.eligibilityGroups.filter((g) => /^(first_gen|women|urm|lgbtq|veteran|disability|low_income|school:.+)$/.test(g)) as EligibilityGroup[],
      workAuthRule: p.workAuthRule, opensAt: isoOrNull(p.opensAt), closesAt: isoOrNull(p.closesAt), rolling: p.rolling,
      applyUrl: p.applyUrl ?? url, atsType: "other", requisitionId: null, comp: null, description: p.description, foundFirst: false,
      // Page extraction always goes through QA until an admin approves it once.
      confidence: Math.min(p.confidence, 0.84), method: "extract" as const, sourceUrl: url,
    };
  });
}

function isoOrNull(s: string | null): string | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
