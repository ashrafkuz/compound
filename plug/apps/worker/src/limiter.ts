import { sql } from "drizzle-orm";
import { LIMITS } from "@plug/core";
import type { Db } from "@plug/db";
import type { WorkerDeps } from "./deps";

/** "job-boards.greenhouse.io/acme" for real boards, "localhost:4100/greenhouse/acme" for the mock ATS. */
export function boardKeyFor(applyUrl: string): { domain: string; boardKey: string } {
  try {
    const u = new URL(applyUrl);
    const segs = u.pathname.split("/").filter(Boolean);
    const take = ["greenhouse", "lever", "ashby", "workday"].includes(segs[0] ?? "") ? 2 : 1;
    return { domain: u.host, boardKey: `${u.host}/${segs.slice(0, take).join("/")}` };
  } catch {
    return { domain: "unknown", boardKey: `unknown/${applyUrl}` };
  }
}

/** Try to take one of the domain's session slots (max 3 live sessions per ATS domain). */
export async function acquireSessionLease(db: Db, domain: string, holder: string, now: Date, ttlMs = 10 * 60_000): Promise<string | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"ats-domain:" + domain}))`);
    await tx.execute(sql`delete from ats_session_leases where domain = ${domain} and expires_at < ${now.toISOString()}`);
    const rows = (await tx.execute(sql`select count(*)::int as n from ats_session_leases where domain = ${domain}`)) as unknown as Array<{ n: number }>;
    if ((rows[0]?.n ?? 0) >= LIMITS.perAtsDomain.maxConcurrentSessions) return null;
    const ins = (await tx.execute(sql`insert into ats_session_leases (domain, holder, acquired_at, expires_at)
      values (${domain}, ${holder}, ${now.toISOString()}, ${new Date(now.getTime() + ttlMs).toISOString()}) returning id`)) as unknown as Array<{ id: string }>;
    return ins[0]!.id;
  });
}

export async function releaseSessionLease(db: Db, id: string) {
  await db.execute(sql`delete from ats_session_leases where id = ${id}`);
}

export class AtsDomainBusyError extends Error {}

/** Run fn while holding a session slot on the domain; waits (polling) for a free slot. */
export async function withSessionLease<T>(deps: Pick<WorkerDeps, "db" | "now" | "sleep" | "workerId">, domain: string, fn: () => Promise<T>, opts: { attempts?: number; pollMs?: number } = {}): Promise<T> {
  const attempts = opts.attempts ?? 60;
  let id: string | null = null;
  for (let i = 0; i < attempts && !id; i++) {
    id = await acquireSessionLease(deps.db, domain, deps.workerId, deps.now());
    if (!id) await deps.sleep(opts.pollMs ?? 2000);
  }
  if (!id) throw new AtsDomainBusyError(`no free browser session slot for ${domain}`);
  try {
    return await fn();
  } finally {
    await releaseSessionLease(deps.db, id);
  }
}

/**
 * Reserve the next submit slot on a board, at least 20 s after the previous one. Returns how long the
 * caller must wait before clicking submit.
 */
export async function reserveBoardSlot(db: Db, boardKey: string, now: Date, minGapMs = LIMITS.perAtsDomain.minSecondsBetweenSubmissionsSameBoard * 1000): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"ats-board:" + boardKey}))`);
    const rows = (await tx.execute(sql`select last_submit_at from ats_rate_limits where board_key = ${boardKey}`)) as unknown as Array<{ last_submit_at: string | Date }>;
    const last = rows[0] ? new Date(rows[0].last_submit_at).getTime() : -Infinity;
    const next = Math.max(now.getTime(), last + minGapMs);
    await tx.execute(sql`insert into ats_rate_limits (board_key, last_submit_at) values (${boardKey}, ${new Date(next).toISOString()})
      on conflict (board_key) do update set last_submit_at = excluded.last_submit_at`);
    return next - now.getTime();
  });
}
