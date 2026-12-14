import { defaultFetcher, type PoliteFetcher } from "../fetcher";
import type { RawPosting } from "../types";
import type { ConnectorOptions } from "./greenhouse";

/**
 * SmartRecruiters Posting API (public, no key):
 * GET https://api.smartrecruiters.com/v1/companies/{companyId}/postings?limit=100&offset=N
 * Job pages live at https://jobs.smartrecruiters.com/{companyId}/{postingId}.
 */
export interface SmartRecruitersPosting {
  id: string;
  name: string;
  uuid?: string;
  refNumber?: string;
  releasedDate?: string;
  company?: { identifier?: string; name?: string };
  location?: { city?: string; region?: string; country?: string; remote?: boolean; fullLocation?: string };
  department?: { label?: string };
  function?: { label?: string };
  typeOfEmployment?: { label?: string };
  experienceLevel?: { label?: string };
  customField?: Array<{ fieldLabel?: string; valueLabel?: string }>;
}

interface Page { offset?: number; limit?: number; totalFound?: number; content?: SmartRecruitersPosting[] }

export function parseSmartRecruiters(pages: Page[], companyId: string, opts: ConnectorOptions = {}): RawPosting[] {
  const out: RawPosting[] = [];
  for (const page of pages) {
    for (const p of page.content ?? []) {
      const loc = p.location;
      const locs = [loc?.fullLocation ?? [loc?.city, loc?.region, loc?.country?.toUpperCase()].filter(Boolean).join(", ")].filter(Boolean) as string[];
      if (loc?.remote) locs.push("Remote");
      out.push({
        externalId: p.id,
        firmName: opts.firmName ?? p.company?.name ?? companyId,
        title: p.name.trim(),
        url: `https://jobs.smartrecruiters.com/${encodeURIComponent(p.company?.identifier ?? companyId)}/${p.id}`,
        locations: locs,
        // The list endpoint has no body text; employment type and level are still strong signals.
        description: [p.typeOfEmployment?.label, p.experienceLevel?.label, p.function?.label].filter(Boolean).join(". "),
        postedAt: p.releasedDate,
        ats: "smartrecruiters",
        requisitionId: p.refNumber ?? p.id,
        department: p.department?.label,
      });
    }
  }
  return out;
}

export async function fetchSmartRecruiters(companyId: string, f: PoliteFetcher = defaultFetcher(), opts: ConnectorOptions & { maxPages?: number } = {}): Promise<RawPosting[]> {
  const base = (opts.baseUrl ?? "https://api.smartrecruiters.com").replace(/\/$/, "");
  const pages: Page[] = [];
  const limit = 100;
  for (let i = 0, offset = 0; i < (opts.maxPages ?? 10); i++) {
    const page = await f.json<Page>(`${base}/v1/companies/${encodeURIComponent(companyId)}/postings?limit=${limit}&offset=${offset}`);
    pages.push(page);
    offset += limit;
    if (!page.content?.length || offset >= (page.totalFound ?? 0)) break;
  }
  return parseSmartRecruiters(pages, companyId, opts);
}
