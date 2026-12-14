import { defaultFetcher, type PoliteFetcher } from "../fetcher";
import type { RawPosting } from "../types";
import type { ConnectorOptions } from "./greenhouse";
import { htmlToText } from "../util";

/** Lever Postings API: GET https://api.lever.co/v0/postings/{site}?mode=json (public, no key). */
export interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  categories?: { location?: string; allLocations?: string[]; commitment?: string; team?: string; department?: string };
  descriptionPlain?: string;
  description?: string;
  additionalPlain?: string;
  lists?: Array<{ text: string; content: string }>;
  workplaceType?: string;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string } | null;
}

export function parseLever(data: LeverPosting[], site: string, opts: ConnectorOptions = {}): RawPosting[] {
  return (Array.isArray(data) ? data : []).map((p) => {
    const locs = p.categories?.allLocations?.length ? p.categories.allLocations : p.categories?.location ? [p.categories.location] : [];
    const lists = (p.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join("\n");
    const description = [p.descriptionPlain ?? htmlToText(p.description), lists, p.additionalPlain].filter(Boolean).join("\n");
    const sr = p.salaryRange;
    return {
      externalId: p.id,
      firmName: opts.firmName ?? site,
      title: p.text.trim(),
      url: p.hostedUrl ?? p.applyUrl,
      locations: p.workplaceType === "remote" && !locs.some((l) => /remote/i.test(l)) ? [...locs, "Remote"] : locs,
      description,
      postedAt: p.createdAt ? new Date(p.createdAt).toISOString() : undefined,
      ats: "lever",
      requisitionId: p.id,
      department: [p.categories?.department, p.categories?.team].filter(Boolean).join(", ") || undefined,
      comp: sr && sr.min ? `${sr.currency ?? "USD"} ${sr.min}${sr.max ? `-${sr.max}` : ""}${sr.interval ? ` ${sr.interval}` : ""}` : null,
    };
  });
}

export async function fetchLever(site: string, f: PoliteFetcher = defaultFetcher(), opts: ConnectorOptions = {}): Promise<RawPosting[]> {
  const base = (opts.baseUrl ?? "https://api.lever.co").replace(/\/$/, "");
  const data = await f.json<LeverPosting[]>(`${base}/v0/postings/${encodeURIComponent(site)}?mode=json`);
  return parseLever(data, site, opts);
}
