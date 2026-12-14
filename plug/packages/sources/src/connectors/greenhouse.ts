import { defaultFetcher, type PoliteFetcher } from "../fetcher";
import type { RawPosting } from "../types";
import { htmlToText } from "../util";

/** Greenhouse Job Board API: GET https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true (public, no key). */
export interface GreenhouseJob {
  id: number;
  internal_job_id?: number;
  title: string;
  absolute_url: string;
  updated_at?: string;
  first_published?: string;
  requisition_id?: string | null;
  company_name?: string;
  location?: { name?: string } | null;
  offices?: Array<{ name?: string; location?: string | null }>;
  departments?: Array<{ name?: string }>;
  content?: string;
}

export interface ConnectorOptions {
  /** Firm name to use when the API doesn't return one. */
  firmName?: string;
  /** Override the API base (the mock ATS uses `${MOCK_ATS_URL}/greenhouse`). */
  baseUrl?: string;
}

export function parseGreenhouse(data: { jobs?: GreenhouseJob[] }, board: string, opts: ConnectorOptions = {}): RawPosting[] {
  return (data.jobs ?? []).map((j) => {
    const locs = [j.location?.name, ...(j.offices ?? []).map((o) => o.location ?? o.name)].filter((x): x is string => !!x && x.trim() !== "");
    return {
      externalId: String(j.id),
      firmName: opts.firmName ?? j.company_name ?? board,
      title: j.title.trim(),
      url: j.absolute_url,
      locations: [...new Set(locs.flatMap((l) => l.split(/\s*;\s*/)))],
      description: htmlToText(j.content),
      postedAt: j.first_published ?? j.updated_at,
      ats: "greenhouse",
      requisitionId: j.requisition_id ? String(j.requisition_id) : String(j.id),
      department: j.departments?.map((d) => d.name).filter(Boolean).join(", ") || undefined,
    };
  });
}

export async function fetchGreenhouse(board: string, f: PoliteFetcher = defaultFetcher(), opts: ConnectorOptions = {}): Promise<RawPosting[]> {
  const base = (opts.baseUrl ?? "https://boards-api.greenhouse.io").replace(/\/$/, "");
  const data = await f.json<{ jobs?: GreenhouseJob[] }>(`${base}/v1/boards/${encodeURIComponent(board)}/jobs?content=true`);
  return parseGreenhouse(data, board, opts);
}
