import Link from "next/link";
import { desc, eq, ilike, sql } from "drizzle-orm";
import { activePass, getDb } from "@plug/db";
import { applications, killSwitches, runs, studentProfiles, users } from "@plug/db/schema";
import { killSwitchAction, userFlagsAction } from "@/app/actions/admin";

function Flag({ userId, field, value, label }: { userId: string; field: string; value: boolean; label: string }) {
  return (
    <form action={userFlagsAction} className="inline-flex items-center gap-2">
      <input type="hidden" name="userId" value={userId} /><input type="hidden" name="field" value={field} /><input type="hidden" name="value" value={value ? "false" : "true"} />
      <span>{label}: <strong>{value ? "on" : "off"}</strong></span>
      <button className="min-h-[36px] rounded border border-ink px-2" data-testid={`flag-${field}`}>Turn {value ? "off" : "on"}</button>
    </form>
  );
}

export default async function Users({ searchParams }: { searchParams: Promise<{ q?: string; id?: string; saved?: string }> }) {
  const sp = await searchParams;
  const db = getDb();
  const list = await db.select().from(users).where(sp.q ? ilike(users.email, `%${sp.q}%`) : undefined).orderBy(desc(users.createdAt)).limit(50);
  const sel = sp.id ? (await db.select().from(users).where(eq(users.id, sp.id)))[0] : undefined;
  const detail = sel
    ? {
        profile: (await db.select().from(studentProfiles).where(eq(studentProfiles.userId, sel.id)))[0],
        pass: await activePass(db, sel.id),
        apps: await db.select({ status: applications.status, n: sql<number>`count(*)::int` }).from(applications).where(eq(applications.userId, sel.id)).groupBy(applications.status),
        lastRuns: await db.select().from(runs).where(eq(runs.userId, sel.id)).orderBy(desc(runs.startedAt)).limit(5),
        killed: (await db.select().from(killSwitches).where(eq(killSwitches.key, sel.id)))[0]?.enabled ?? false,
      }
    : null;
  return (
    <>
      <h1>Users</h1>
      <form className="flex gap-2" action="/admin/users"><input name="q" defaultValue={sp.q} placeholder="email contains" className="max-w-xs" /><button className="rounded border border-ink px-3">Search</button></form>
      {sel && detail ? (
        <section className="space-y-2 rounded-[12px] border border-ink p-4">
          <h2>{sel.email} {sp.saved ? <span className="text-ok">saved</span> : null}</h2>
          <p>Role {sel.role} · handle {sel.handle} · joined {sel.createdAt.slice(0, 10)} {sel.deletedAt ? <strong className="text-bad">· deletion requested {sel.deletedAt.slice(0, 10)}</strong> : null}</p>
          <p>Onboarding: {detail.profile?.onboardingCompletedAt ? `done ${detail.profile.onboardingCompletedAt.slice(0, 10)}` : `step ${detail.profile?.onboardingStep ?? 0}`} · Plan: {detail.pass ? `${detail.pass.planCode} until ${detail.pass.endsAt.slice(0, 10)}` : "free"}</p>
          <div className="flex flex-wrap gap-4">
            <Flag userId={sel.id} field="autoSubmitEnabled" value={sel.autoSubmitEnabled} label="Auto-submit enabled (M1: admin turns this on per user)" />
            <Flag userId={sel.id} field="paused" value={sel.paused} label="Paused" />
            <form action={killSwitchAction} className="inline-flex items-center gap-2">
              <input type="hidden" name="scope" value="user" /><input type="hidden" name="key" value={sel.id} /><input type="hidden" name="enabled" value={detail.killed ? "false" : "true"} />
              <span>User kill switch: <strong>{detail.killed ? "KILLED" : "off"}</strong></span><button className="min-h-[36px] rounded border border-ink px-2">{detail.killed ? "Restore" : "Kill"}</button>
            </form>
          </div>
          <p>Applications: {detail.apps.map((a) => `${a.status} ${a.n}`).join(", ") || "none"}</p>
          <table><tbody>{detail.lastRuns.map((r) => <tr key={r.id}><td>{r.startedAt.slice(0, 16)}</td><td>{r.status}</td><td>${(Number(r.costCents) / 100).toFixed(3)}</td><td>{r.error}</td></tr>)}</tbody></table>
        </section>
      ) : null}
      <table>
        <thead><tr><th>Email</th><th>Role</th><th>Auto-submit</th><th>Joined</th></tr></thead>
        <tbody>{list.map((u) => <tr key={u.id}><td><Link className="link" href={`/admin/users?id=${u.id}`}>{u.email}</Link></td><td>{u.role}</td><td>{u.autoSubmitEnabled ? "on" : "off"}</td><td>{u.createdAt.slice(0, 10)}</td></tr>)}</tbody>
      </table>
    </>
  );
}
