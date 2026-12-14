import Link from "next/link";
import { sql } from "drizzle-orm";
import { getDb } from "@plug/db";

export default async function AdminHome() {
  const db = getDb();
  const one = async (q: ReturnType<typeof sql>) => Number(((await db.execute(q)) as unknown as Array<{ n: number }>)[0]?.n ?? 0);
  const [usersN, live, qa, queued, submitted24, failedRuns, costToday, globalOff] = await Promise.all([
    one(sql`select count(*)::int n from users where deleted_at is null`),
    one(sql`select count(*)::int n from programs where status = 'live'`),
    one(sql`select count(*)::int n from qa_items where status = 'open'`),
    one(sql`select count(*)::int n from applications where status in ('queued','needs_you')`),
    one(sql`select count(*)::int n from applications where submitted_at > now() - interval '24 hours'`),
    one(sql`select count(*)::int n from runs where status = 'failed' and started_at > now() - interval '24 hours'`),
    one(sql`select coalesce(sum(cost_cents),0)::float n from runs where started_at > now() - interval '24 hours'`),
    one(sql`select count(*)::int n from kill_switches where scope='global' and enabled`),
  ]);
  const tiles: Array<[string, string | number, string]> = [
    ["Users", usersN, "/admin/users"], ["Live programs", live, "/admin/catalog"], ["QA queue", qa, "/admin/catalog"], ["Waiting on students", queued, "/admin/submissions"],
    ["Submitted (24h)", submitted24, "/admin/submissions"], ["Failed runs (24h)", failedRuns, "/admin/runs"], ["AI cost (24h)", `$${(costToday / 100).toFixed(2)}`, "/admin/costs"],
    ["Global auto-submit", globalOff ? "KILLED" : "on", "/admin/switches"],
  ];
  return (
    <>
      <h1>Overview</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([label, v, href]) => (
          <Link key={label} href={href} className="rounded-[12px] border border-line p-4 hover:border-ink">
            <div className="text-muted">{label}</div>
            <div className="text-2xl font-bold">{v}</div>
          </Link>
        ))}
      </div>
    </>
  );
}
