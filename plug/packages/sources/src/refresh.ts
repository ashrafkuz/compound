import { and, eq, ne, sql } from "drizzle-orm";
import { cycleFor, LIMITS, log, normalizeFirm, type CostMeter, type LlmClient } from "@plug/core";
import { schema as s, type Db } from "@plug/db";
import { classifyPostings } from "./classify";
import { fetchAshby } from "./connectors/ashby";
import { fetchCommunityList, SIMPLIFY_ATTRIBUTION, SIMPLIFY_README_URL, type CommunityListing } from "./connectors/community";
import { fetchGreenhouse, type ConnectorOptions } from "./connectors/greenhouse";
import { fetchLever } from "./connectors/lever";
import { fetchSmartRecruiters } from "./connectors/smartrecruiters";
import { fetchWorkday, type WorkdaySite } from "./connectors/workday";
import { extractFromPage } from "./extract";
import { defaultFetcher, type PoliteFetcher } from "./fetcher";
import { importRegistryCsv, loadAtsBoards, loadRegistryFile, type AtsBoardEntry } from "./registry";
import type { ProgramDraft, RawPosting, RefreshSummary, SourceRunSummary } from "./types";
import { firmSlug, hashOf, sameListing } from "./util";

export interface RefreshOptions {
  sourceIds?: string[];
  fetcher?: PoliteFetcher;
  now?: Date;
  llm?: LlmClient;
  meter?: CostMeter;
}

type SourceRow = typeof s.sources.$inferSelect;
type ProgramRow = typeof s.programs.$inferSelect;

export interface AtsSourceConfig extends ConnectorOptions {
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workday";
  board: string;
  firmName: string;
  workday?: WorkdaySite;
}

/** Fetch raw postings for one ATS-board source. */
export async function fetchAtsSource(cfg: AtsSourceConfig, f: PoliteFetcher): Promise<RawPosting[]> {
  const opts = { firmName: cfg.firmName, baseUrl: cfg.baseUrl };
  switch (cfg.ats) {
    case "greenhouse": return fetchGreenhouse(cfg.board, f, opts);
    case "lever": return fetchLever(cfg.board, f, opts);
    case "ashby": return fetchAshby(cfg.board, f, opts);
    case "smartrecruiters": return fetchSmartRecruiters(cfg.board, f, opts);
    case "workday": {
      if (!cfg.workday) throw new Error(`workday source ${cfg.board} has no host/tenant/site`);
      return fetchWorkday(cfg.workday, f, opts);
    }
  }
}

const ELIGIBILITY_FIELDS = ["classYears", "eligibilityGroups", "workAuthRule", "gradWindow"] as const;

function material(d: Pick<ProgramDraft, "title" | "programType" | "track" | "locations" | "classYears" | "gradWindow" | "eligibilityGroups" | "workAuthRule" | "opensAt" | "closesAt" | "rolling" | "applyUrl" | "requisitionId" | "description" | "comp">) {
  return {
    title: d.title, programType: d.programType, track: d.track ?? null, locations: [...d.locations].sort(), classYears: [...d.classYears].sort(),
    gradWindow: d.gradWindow ?? null, eligibilityGroups: [...d.eligibilityGroups].sort(), workAuthRule: d.workAuthRule,
    opensAt: d.opensAt ? d.opensAt.slice(0, 10) : null, closesAt: d.closesAt ? d.closesAt.slice(0, 10) : null, rolling: d.rolling,
    applyUrl: d.applyUrl, requisitionId: d.requisitionId ?? null, description: d.description ?? null, comp: d.comp ?? null,
  };
}

export function contentHash(d: Parameters<typeof material>[0]): string {
  return hashOf(material(d));
}

function rowAsDraftish(p: ProgramRow) {
  return {
    title: p.title, programType: p.programType as ProgramDraft["programType"], track: (p.track as ProgramDraft["track"]) ?? null, locations: p.locations,
    classYears: p.classYears, gradWindow: p.gradWindow ?? null, eligibilityGroups: p.eligibilityGroups as ProgramDraft["eligibilityGroups"],
    workAuthRule: p.workAuthRule as ProgramDraft["workAuthRule"], opensAt: p.opensAt, closesAt: p.closesAt, rolling: p.rolling, applyUrl: p.applyUrl,
    requisitionId: p.requisitionId, description: p.description, comp: p.comp,
  };
}

function diffOf(before: ReturnType<typeof material>, after: ReturnType<typeof material>) {
  const out: Record<string, { before: unknown; after: unknown }> = {};
  for (const k of Object.keys(after) as Array<keyof typeof after>) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out[k] = { before: before[k], after: after[k] };
  }
  return out;
}

function cycleOf(d: ProgramDraft, now: Date): string {
  const y = d.title.match(/\b(20\d\d)\b/)?.[1];
  return y ?? cycleFor(now);
}

class FirmCache {
  private byKey = new Map<string, { id: string; name: string }>();
  constructor(private db: Db) {}
  async load() {
    for (const f of await this.db.select({ id: s.firms.id, name: s.firms.name, slug: s.firms.slug }).from(s.firms)) {
      this.byKey.set(normalizeFirm(f.name), f);
      this.byKey.set(`slug:${f.slug}`, f);
    }
  }
  async resolve(name: string, extra: { atsType?: string; atsBoard?: string; careersUrl?: string } = {}): Promise<string> {
    const hit = this.byKey.get(normalizeFirm(name)) ?? this.byKey.get(`slug:${firmSlug(name)}`);
    if (hit) return hit.id;
    const [row] = await this.db.insert(s.firms).values({ name, slug: firmSlug(name), atsType: extra.atsType ?? null, atsBoard: extra.atsBoard ?? null, careersUrl: extra.careersUrl ?? null })
      .onConflictDoUpdate({ target: s.firms.slug, set: { name: sql`${s.firms.name}` } }).returning({ id: s.firms.id, name: s.firms.name });
    this.byKey.set(normalizeFirm(name), row!);
    this.byKey.set(`slug:${firmSlug(name)}`, row!);
    return row!.id;
  }
}

async function openQa(db: Db, programId: string, reason: string, diff: unknown) {
  const [existing] = await db.select({ id: s.qaItems.id }).from(s.qaItems).where(and(eq(s.qaItems.programId, programId), eq(s.qaItems.reason, reason), eq(s.qaItems.status, "open")));
  if (existing) await db.update(s.qaItems).set({ diff }).where(eq(s.qaItems.id, existing.id));
  else await db.insert(s.qaItems).values({ programId, reason, diff });
}

async function upsertCycle(db: Db, programKey: string, cycle: string, openedAt: string | null, closedAt: string | null) {
  await db.execute(sql`
    insert into program_cycles (program_key, cycle, opened_at, closed_at) values (${programKey}, ${cycle}, ${openedAt}, ${closedAt})
    on conflict (program_key, cycle) do update set
      opened_at = coalesce(program_cycles.opened_at, excluded.opened_at),
      closed_at = coalesce(excluded.closed_at, program_cycles.closed_at)`);
}

interface CommunityIndex { exists: boolean; byFirm: Map<string, Array<{ firmName: string; title: string }>> }

async function loadCommunityIndex(db: Db): Promise<CommunityIndex> {
  const rows = await db.select({ firmName: s.communityListings.firmName, title: s.communityListings.title }).from(s.communityListings);
  const byFirm = new Map<string, Array<{ firmName: string; title: string }>>();
  for (const r of rows) {
    const k = normalizeFirm(r.firmName);
    byFirm.set(k, [...(byFirm.get(k) ?? []), r]);
  }
  return { exists: rows.length > 0, byFirm };
}

function inCommunity(idx: CommunityIndex, d: { firmName: string; title: string }) {
  return (idx.byFirm.get(normalizeFirm(d.firmName)) ?? []).some((l) => sameListing(l, d));
}

/** Upsert classified drafts for one source and diff them against what we had. */
export async function upsertDrafts(
  db: Db, source: SourceRow, drafts: ProgramDraft[], ctx: { now: Date; firms: FirmCache; community: CommunityIndex; closeMissing: boolean; fetched?: number },
): Promise<Pick<SourceRunSummary, "new" | "changed" | "unchanged" | "closed" | "qa" | "kept">> {
  const nowIso = ctx.now.toISOString();
  const res = { new: 0, changed: 0, unchanged: 0, closed: 0, qa: 0, kept: drafts.length };
  const seen = new Set<string>();
  const cfg = source.config as Partial<AtsSourceConfig>;

  for (const d of drafts) {
    const firmId = source.firmId ?? (await ctx.firms.resolve(d.firmName, { atsType: cfg.ats, atsBoard: cfg.board }));
    const hash = contentHash(d);
    const [existing] = await db.select().from(s.programs).where(and(eq(s.programs.firmId, firmId), eq(s.programs.applyUrl, d.applyUrl)));
    const lowConfidence = d.confidence < LIMITS.qaConfidenceThreshold;
    const alwaysQa = d.method === "registry" || d.method === "extract";
    const values = {
      firmId, programKey: d.programKey, title: d.title, programType: d.programType, track: d.track, locations: d.locations, classYears: d.classYears,
      gradWindow: d.gradWindow, eligibilityGroups: d.eligibilityGroups, workAuthRule: d.workAuthRule, opensAt: d.opensAt, closesAt: d.closesAt,
      rolling: d.rolling, applyUrl: d.applyUrl, atsType: d.atsType, requisitionId: d.requisitionId, comp: d.comp, description: d.description,
      sourceId: source.id, extractedAt: nowIso, confidence: d.confidence, contentHash: hash, updatedAt: nowIso,
    };

    if (!existing) {
      const status = lowConfidence || alwaysQa ? "draft" : "live";
      const foundFirst = status === "live" && ctx.community.exists && !inCommunity(ctx.community, d);
      const [row] = await db.insert(s.programs).values({ ...values, status, foundFirst }).returning({ id: s.programs.id });
      seen.add(row!.id);
      res.new++;
      if (status === "draft") {
        await openQa(db, row!.id, d.method === "registry" ? "registry_new" : d.method === "extract" ? "new_extracted" : "low_confidence", { confidence: d.confidence, method: d.method ?? "rules", notes: d.notes ?? null, sourceUrl: d.sourceUrl ?? null });
        res.qa++;
      }
      if (d.lastCycle) await upsertCycle(db, d.programKey, d.lastCycle.cycle, d.lastCycle.openedAt, d.lastCycle.closedAt);
      if (d.method !== "registry") await upsertCycle(db, d.programKey, cycleOf(d, ctx.now), d.opensAt ?? nowIso, d.closesAt && new Date(d.closesAt) < ctx.now ? d.closesAt : null);
      continue;
    }

    seen.add(existing.id);
    if (d.lastCycle) await upsertCycle(db, d.programKey, d.lastCycle.cycle, d.lastCycle.openedAt, d.lastCycle.closedAt);
    if (existing.contentHash === hash) {
      res.unchanged++;
      const reopen = existing.status === "closed" && d.method !== "registry";
      await db.update(s.programs).set({ extractedAt: nowIso, ...(reopen ? { status: "live" as const, updatedAt: nowIso } : {}) }).where(eq(s.programs.id, existing.id));
      if (reopen) await upsertCycle(db, d.programKey, cycleOf(d, ctx.now), nowIso, null);
      continue;
    }

    res.changed++;
    const before = material(rowAsDraftish(existing));
    const after = material(d);
    const diff = diffOf(before, after);
    const eligibilityChanged = ELIGIBILITY_FIELDS.some((k) => k in diff);
    let status = existing.status;
    let reason: string | null = null;
    if (eligibilityChanged) { status = "draft"; reason = "eligibility_changed"; }
    else if (alwaysQa) { status = "draft"; reason = d.method === "registry" ? "registry_changed" : "extracted_changed"; }
    else if (lowConfidence) { status = "draft"; reason = "changed_low_confidence"; }
    else if (existing.status === "closed") status = "live";
    await db.update(s.programs).set({ ...values, status }).where(eq(s.programs.id, existing.id));
    if (reason) { await openQa(db, existing.id, reason, diff); res.qa++; }
    if (d.method !== "registry") await upsertCycle(db, d.programKey, cycleOf(d, ctx.now), d.opensAt ?? existing.opensAt ?? nowIso, null);
  }

  if (ctx.closeMissing) {
    const stale = await db.select({ id: s.programs.id, programKey: s.programs.programKey, title: s.programs.title, closesAt: s.programs.closesAt })
      .from(s.programs).where(and(eq(s.programs.sourceId, source.id), ne(s.programs.status, "closed")));
    const missing = stale.filter((p) => !seen.has(p.id));
    // A board that suddenly returns nothing is more likely broken than empty: don't close everything on it.
    if ((ctx.fetched ?? drafts.length) === 0 && missing.length >= 2) {
      log.warn("source returned no programs; not closing", { source: source.name, had: missing.length });
    } else {
      for (const p of missing) {
        await db.update(s.programs).set({ status: "closed", closesAt: p.closesAt ?? nowIso, updatedAt: nowIso }).where(eq(s.programs.id, p.id));
        await db.execute(sql`update program_cycles set closed_at = coalesce(closed_at, ${nowIso}) where program_key = ${p.programKey} and cycle = ${cycleFor(ctx.now)}`);
        res.closed++;
      }
    }
  }
  return res;
}

/** Store community listings; mark Plug programs found_first when they were live before the list caught up. */
export async function upsertCommunityListings(db: Db, source: SourceRow, listings: CommunityListing[], now: Date) {
  let inserted = 0;
  let foundFirst = 0;
  const live = await db.select({ id: s.programs.id, title: s.programs.title, firmName: s.firms.name, createdAt: s.programs.createdAt, foundFirst: s.programs.foundFirst })
    .from(s.programs).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId)).where(ne(s.programs.status, "draft"));
  for (const l of listings) {
    if (l.closed) continue;
    const [row] = await db.insert(s.communityListings).values({ sourceId: source.id, firmName: l.firmName, title: l.title, url: l.url, firstSeenAt: now.toISOString() })
      .onConflictDoNothing().returning({ id: s.communityListings.id });
    if (!row) continue;
    inserted++;
    for (const p of live) {
      if (!p.foundFirst && new Date(p.createdAt) < now && sameListing({ firmName: p.firmName, title: p.title }, l)) {
        await db.update(s.programs).set({ foundFirst: true }).where(eq(s.programs.id, p.id));
        p.foundFirst = true;
        foundFirst++;
      }
    }
  }
  return { inserted, foundFirst };
}

/** Coverage of a community list: share of its open listings Plug also has. */
export async function communityCoverage(db: Db): Promise<{ listings: number; covered: number; share: number }> {
  const listings = await db.select({ firmName: s.communityListings.firmName, title: s.communityListings.title }).from(s.communityListings);
  const programs = await db.select({ title: s.programs.title, firmName: s.firms.name }).from(s.programs).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId));
  let covered = 0;
  for (const l of listings) if (programs.some((p) => sameListing(p, l))) covered++;
  return { listings: listings.length, covered, share: listings.length ? covered / listings.length : 0 };
}

const KIND_ORDER: Record<string, number> = { community_list: 0, registry: 1, ats_api: 2, page: 3, scholarship: 4, user_submitted: 5 };

/**
 * Nightly catalog refresh: for each active source fetch, classify, upsert, diff (new/changed/closed),
 * send low-confidence and eligibility changes to QA as drafts, keep program_cycles history, close stale.
 */
export async function refreshCatalog(db: Db, opts: RefreshOptions = {}): Promise<RefreshSummary> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  const f = opts.fetcher ?? defaultFetcher();
  let sources = await db.select().from(s.sources).where(eq(s.sources.active, true));
  if (opts.sourceIds?.length) sources = sources.filter((x) => opts.sourceIds!.includes(x.id));
  sources.sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9));

  const firms = new FirmCache(db);
  await firms.load();
  const summary: RefreshSummary = {
    startedAt: now.toISOString(), finishedAt: "", sources: sources.length, ok: 0, errors: 0, errorRate: 0,
    new: 0, changed: 0, unchanged: 0, closed: 0, qa: 0, communityNew: 0, foundFirst: 0, perSource: [],
  };

  let community = await loadCommunityIndex(db);
  for (const src of sources) {
    const t0 = Date.now();
    const per: SourceRunSummary = { sourceId: src.id, name: src.name, kind: src.kind, ok: true, fetched: 0, kept: 0, new: 0, changed: 0, unchanged: 0, closed: 0, qa: 0, ms: 0 };
    try {
      const cfg = src.config as Record<string, any>;
      if (src.config?.synthetic) { per.ms = Date.now() - t0; summary.perSource.push(per); summary.ok++; continue; }
      if (src.kind === "community_list") {
        const listings = await fetchCommunityList(cfg.url, f);
        per.fetched = listings.length;
        const r = await upsertCommunityListings(db, src, listings, now);
        per.new = r.inserted;
        summary.communityNew += r.inserted;
        summary.foundFirst += r.foundFirst;
        community = await loadCommunityIndex(db);
      } else {
        let drafts: ProgramDraft[] = [];
        let closeMissing = false;
        if (src.kind === "ats_api") {
          const raw = await fetchAtsSource(cfg as AtsSourceConfig, f);
          per.fetched = raw.length;
          drafts = await classifyPostings(raw, opts.llm, { now, meter: opts.meter });
          closeMissing = true;
        } else if (src.kind === "registry") {
          drafts = cfg.csv ? importRegistryCsv(cfg.csv) : loadRegistryFile(cfg.file ?? "early-programs.csv");
          per.fetched = drafts.length;
        } else if (src.kind === "page" || src.kind === "scholarship") {
          const html = await f.text(cfg.url);
          drafts = await extractFromPage(cfg.url, html, opts.llm, { firmName: cfg.firmName, meter: opts.meter });
          per.fetched = drafts.length;
          closeMissing = true;
        } else {
          per.ms = Date.now() - t0; summary.perSource.push(per); summary.ok++; continue;
        }
        const r = await upsertDrafts(db, src, drafts, { now, firms, community, closeMissing, fetched: per.fetched });
        Object.assign(per, r);
      }
      await db.update(s.sources).set({ lastRunAt: now.toISOString(), lastStatus: "ok", lastError: null, lastCount: per.fetched }).where(eq(s.sources.id, src.id));
      summary.ok++;
    } catch (e) {
      per.ok = false;
      per.error = (e as Error).message;
      summary.errors++;
      log.warn("source refresh failed", { source: src.name, error: per.error });
      await db.update(s.sources).set({ lastRunAt: now.toISOString(), lastStatus: "error", lastError: per.error.slice(0, 500) }).where(eq(s.sources.id, src.id));
    }
    per.ms = Date.now() - t0;
    summary.perSource.push(per);
    summary.new += per.kind === "community_list" ? 0 : per.new;
    summary.changed += per.changed;
    summary.unchanged += per.unchanged;
    summary.closed += per.closed;
    summary.qa += per.qa;
  }
  summary.errorRate = summary.sources ? summary.errors / summary.sources : 0;
  summary.finishedAt = new Date(now.getTime() + (Date.now() - started)).toISOString();
  return summary;
}

/** Create (or update) one ats_api source per curated board. Idempotent by (kind, name). */
export async function ensureBoardSources(db: Db, boards: AtsBoardEntry[], opts: { onlyVerified?: boolean } = {}) {
  const existing = await db.select().from(s.sources).where(eq(s.sources.kind, "ats_api"));
  const ids: string[] = [];
  for (const b of boards) {
    if (opts.onlyVerified && !b.verified) continue;
    const name = `${b.ats}:${b.board}${b.workday ? `:${b.workday.site}` : ""}`;
    const config = { ats: b.ats, board: b.board, firmName: b.firm, workday: b.workday, verified: b.verified, industry: b.industry, terms: "Public listing API; read-only." };
    const hit = existing.find((x) => x.name === name);
    if (hit) { await db.update(s.sources).set({ config }).where(eq(s.sources.id, hit.id)); ids.push(hit.id); }
    else {
      const [row] = await db.insert(s.sources).values({ kind: "ats_api", name, config }).returning({ id: s.sources.id });
      ids.push(row!.id);
    }
  }
  return ids;
}

export async function ensureSource(db: Db, kind: SourceRow["kind"], name: string, config: Record<string, unknown>): Promise<string> {
  const [hit] = await db.select().from(s.sources).where(and(eq(s.sources.kind, kind), eq(s.sources.name, name)));
  if (hit) { await db.update(s.sources).set({ config }).where(eq(s.sources.id, hit.id)); return hit.id; }
  const [row] = await db.insert(s.sources).values({ kind, name, config }).returning({ id: s.sources.id });
  return row!.id;
}


/**
 * Registers the curated default sources (verified public ATS boards, the early-programs registry and the
 * community list). Idempotent: existing rows keep their id and get their config refreshed. The worker
 * calls this on boot so a fresh database has something to crawl without a manual step.
 */
export async function ensureDefaultSources(db: Db, opts: { all?: boolean; limit?: number; community?: boolean } = {}): Promise<string[]> {
  const boards = loadAtsBoards().filter((b) => opts.all || b.verified).slice(0, opts.limit ?? Infinity);
  const ids = await ensureBoardSources(db, boards);
  ids.push(await ensureSource(db, "registry", "Early programs registry", { file: "early-programs.csv" }));
  if (opts.community !== false) {
    ids.unshift(await ensureSource(db, "community_list", "SimplifyJobs Summer 2027", { url: SIMPLIFY_README_URL, attribution: SIMPLIFY_ATTRIBUTION, use: "coverage and found_first only" }));
  }
  return ids;
}
