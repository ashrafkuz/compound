import { defaultFetcher, type PoliteFetcher } from "../fetcher";
import type { RawPosting } from "../types";
import type { ConnectorOptions } from "./greenhouse";

/**
 * Workday career sites expose a read-only JSON search used by their own front end:
 * POST https://{tenant}.{wdN}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
 * body {"appliedFacets":{},"limit":20,"offset":0,"searchText":"intern"}
 * We only read listings here. Applying on Workday needs an account, so it is always assisted (docs/02 §5).
 */
export interface WorkdaySite { host: string; tenant: string; site: string }

export interface WorkdayPosting {
  title: string;
  externalPath: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
  remoteType?: string;
}

interface WorkdayPage { total?: number; jobPostings?: WorkdayPosting[] }

/** Parse "https://blackrock.wd1.myworkdayjobs.com/en-US/BlackRock_Early_Careers_Program" into its parts. */
export function parseWorkdayUrl(url: string): WorkdaySite | null {
  const m = url.match(/^https?:\/\/(([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com)\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/);
  return m ? { host: m[1]!, tenant: m[2]!, site: m[3]! } : null;
}

/** "Posted 3 Days Ago" / "Posted Today" / "Posted 30+ Days Ago" to an ISO date. */
export function workdayPostedOn(s: string | undefined, now = new Date()): string | undefined {
  if (!s) return undefined;
  if (/today/i.test(s)) return now.toISOString();
  if (/yesterday/i.test(s)) return new Date(now.getTime() - 86_400_000).toISOString();
  const m = s.match(/(\d+)\+?\s+days?/i);
  return m ? new Date(now.getTime() - Number(m[1]) * 86_400_000).toISOString() : undefined;
}

export function parseWorkday(pages: WorkdayPage[], site: WorkdaySite, opts: ConnectorOptions & { now?: Date } = {}): RawPosting[] {
  const seen = new Set<string>();
  const out: RawPosting[] = [];
  for (const page of pages) {
    for (const p of page.jobPostings ?? []) {
      if (seen.has(p.externalPath)) continue;
      seen.add(p.externalPath);
      const req = p.bulletFields?.find((b) => /^[A-Z]{0,4}[-_]?\d{3,}/.test(b)) ?? p.externalPath.match(/_([A-Z]*-?\d+)$/)?.[1];
      out.push({
        externalId: p.externalPath,
        firmName: opts.firmName ?? site.tenant,
        title: p.title.trim(),
        url: `https://${site.host}/${site.site}${p.externalPath}`,
        locations: p.locationsText ? [p.locationsText] : [],
        description: p.remoteType ?? "",
        postedAt: workdayPostedOn(p.postedOn, opts.now),
        ats: "workday",
        requisitionId: req ?? p.externalPath,
      });
    }
  }
  return out;
}

export async function fetchWorkday(site: WorkdaySite, f: PoliteFetcher = defaultFetcher(), opts: ConnectorOptions & { searchText?: string; maxPages?: number } = {}): Promise<RawPosting[]> {
  const base = (opts.baseUrl ?? `https://${site.host}`).replace(/\/$/, "");
  const url = `${base}/wday/cxs/${site.tenant}/${site.site}/jobs`;
  const pages: WorkdayPage[] = [];
  const limit = 20;
  for (let i = 0, offset = 0; i < (opts.maxPages ?? 10); i++) {
    const page = await f.json<WorkdayPage>(url, { method: "POST", body: { appliedFacets: {}, limit, offset, searchText: opts.searchText ?? "intern" } });
    pages.push(page);
    offset += limit;
    if (!page.jobPostings?.length || offset >= (page.total ?? 0)) break;
  }
  return parseWorkday(pages, site, opts);
}
