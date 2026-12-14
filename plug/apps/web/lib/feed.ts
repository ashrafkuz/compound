import { and, eq, inArray, isNull } from "drizzle-orm";
import { withUser } from "@plug/db";
import { applications, firms, matches, programCycles, programs } from "@plug/db/schema";
import { LIMITS } from "@plug/core";
import { forecastText } from "./forecast";
import { previewFor } from "./student";

export interface FeedItem {
  programId: string; firm: string; firmId: string; title: string; type: string; track: string | null; locations: string[];
  opensAt: string | null; closesAt: string | null; rolling: boolean; foundFirst: boolean; fit: number; reason: string; applyUrl: string;
  forecast: string | null; status: string | null; group: "opens_soon" | "open_now" | "closing_week";
}

export function groupFor(opensAt: string | null, closesAt: string | null, now = new Date()): FeedItem["group"] {
  if (opensAt && new Date(opensAt) > now) return "opens_soon";
  if (closesAt && new Date(closesAt).getTime() - now.getTime() <= 7 * 86_400_000) return "closing_week";
  return "open_now";
}

export async function loadFeed(userId: string, showLowFit: boolean): Promise<{ items: FeedItem[]; preview: boolean }> {
  const now = new Date();
  const stored = await withUser(userId, async (tx) => {
    const rows = await tx
      .select({ m: matches, p: programs, firm: firms.name })
      .from(matches)
      .innerJoin(programs, eq(programs.id, matches.programId))
      .innerJoin(firms, eq(firms.id, programs.firmId))
      .where(and(eq(matches.userId, userId), eq(programs.status, "live")));
    const visible = rows.filter((r) => !r.m.hidden && (showLowFit || r.m.fit >= LIMITS.fitHiddenBelow));
    const keys = [...new Set(visible.map((r) => r.p.programKey))];
    const cycles = keys.length ? await tx.select().from(programCycles).where(inArray(programCycles.programKey, keys)) : [];
    const apps = await tx.select({ programId: applications.programId, status: applications.status }).from(applications).where(eq(applications.userId, userId));
    const appBy = new Map(apps.map((a) => [a.programId, a.status]));
    await tx.update(matches).set({ viewedAt: now.toISOString() }).where(and(eq(matches.userId, userId), isNull(matches.viewedAt)));
    return visible
      .sort((a, b) => Number(b.m.priority) - Number(a.m.priority))
      .map<FeedItem>((r) => ({
        programId: r.p.id, firm: r.firm, firmId: r.p.firmId, title: r.p.title, type: r.p.programType, track: r.p.track, locations: r.p.locations,
        opensAt: r.p.opensAt, closesAt: r.p.closesAt, rolling: r.p.rolling, foundFirst: r.p.foundFirst, fit: r.m.fit, reason: r.m.reason, applyUrl: r.p.applyUrl,
        forecast: forecastText(cycles.filter((c) => c.programKey === r.p.programKey), now, r.p.opensAt), status: appBy.get(r.p.id) ?? null,
        group: groupFor(r.p.opensAt, r.p.closesAt, now),
      }));
  });
  if (stored.length) return { items: stored, preview: false };

  // No scored matches yet (first run hasn't happened): show the deterministic first look.
  const preview = await previewFor(userId);
  const keys = await withUser(userId, async (tx) => {
    const ids = preview.map((m) => m.program.id);
    if (!ids.length) return { keyById: new Map<string, string>(), cycles: [] as Array<typeof programCycles.$inferSelect> };
    const ks = await tx.select({ id: programs.id, key: programs.programKey }).from(programs).where(inArray(programs.id, ids));
    const keyById = new Map(ks.map((k) => [k.id, k.key]));
    const cycles = await tx.select().from(programCycles).where(inArray(programCycles.programKey, [...new Set(ks.map((k) => k.key))]));
    return { keyById, cycles };
  });
  return {
    preview: true,
    items: preview
      .filter((m) => showLowFit || m.fit >= LIMITS.fitHiddenBelow)
      .map((m) => ({
        programId: m.program.id, firm: m.program.firmName, firmId: m.program.firmId, title: m.program.title, type: m.program.programType, track: m.program.track ?? null,
        locations: m.program.locations, opensAt: m.program.opensAt ?? null, closesAt: m.program.closesAt ?? null, rolling: m.program.rolling, foundFirst: m.program.foundFirst,
        fit: m.fit, reason: m.reason, applyUrl: m.program.applyUrl, status: null, group: groupFor(m.program.opensAt ?? null, m.program.closesAt ?? null, now),
        forecast: forecastText(keys.cycles.filter((c) => c.programKey === keys.keyById.get(m.program.id)), now, m.program.opensAt),
      })),
  };
}
