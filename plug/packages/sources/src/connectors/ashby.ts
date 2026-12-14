import { defaultFetcher, type PoliteFetcher } from "../fetcher";
import type { RawPosting } from "../types";
import type { ConnectorOptions } from "./greenhouse";
import { htmlToText } from "../util";

/** Ashby Posting API: GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true (public, no key). */
export interface AshbyJob {
  id: string;
  title: string;
  department?: string;
  team?: string;
  employmentType?: string;
  location?: string;
  secondaryLocations?: Array<{ location?: string }>;
  isRemote?: boolean;
  isListed?: boolean;
  publishedAt?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionHtml?: string;
  descriptionPlain?: string;
  compensation?: { compensationTierSummary?: string | null; scrapeableCompensationSalarySummary?: string | null } | null;
}

export function parseAshby(data: { jobs?: AshbyJob[]; organizationName?: string }, board: string, opts: ConnectorOptions = {}): RawPosting[] {
  return (data.jobs ?? [])
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const locs = [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)].filter((x): x is string => !!x);
      if (j.isRemote && !locs.some((l) => /remote/i.test(l))) locs.push("Remote");
      return {
        externalId: j.id,
        firmName: opts.firmName ?? data.organizationName ?? board,
        title: j.title.trim(),
        url: j.jobUrl ?? j.applyUrl ?? "",
        locations: locs,
        description: j.descriptionPlain ?? htmlToText(j.descriptionHtml),
        postedAt: j.publishedAt,
        ats: "ashby" as const,
        requisitionId: j.id,
        department: [j.department, j.team].filter(Boolean).join(", ") || undefined,
        comp: j.compensation?.scrapeableCompensationSalarySummary ?? j.compensation?.compensationTierSummary ?? null,
      };
    });
}

export async function fetchAshby(board: string, f: PoliteFetcher = defaultFetcher(), opts: ConnectorOptions = {}): Promise<RawPosting[]> {
  const base = (opts.baseUrl ?? "https://api.ashbyhq.com").replace(/\/$/, "");
  const data = await f.json<{ jobs?: AshbyJob[] }>(`${base}/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`);
  return parseAshby(data, board, opts);
}
