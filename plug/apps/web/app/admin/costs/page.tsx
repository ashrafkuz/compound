import { sql } from "drizzle-orm";
import { LIMITS } from "@plug/core";
import { getDb } from "@plug/db";

type Row = Record<string, unknown>;

export default async function Costs() {
  const db = getDb();
  const daily = (await db.execute(sql`select to_char(date_trunc('day', started_at), 'YYYY-MM-DD') as day, count(*)::int as runs, coalesce(sum(cost_cents),0)::float as cents, coalesce(max(cost_cents),0)::float as max_cents from runs where started_at > now() - interval '30 days' group by 1 order by 1 desc`)) as unknown as Row[];
  const top = (await db.execute(sql`select u.email, count(*)::int as runs, coalesce(sum(r.cost_cents),0)::float as cents, coalesce(avg(r.cost_cents),0)::float as avg_cents from runs r join users u on u.id = r.user_id where r.started_at > now() - interval '30 days' group by u.email order by cents desc limit 25`)) as unknown as Row[];
  const total = daily.reduce((a, r) => a + Number(r.cents), 0);
  const $ = (c: unknown) => `$${(Number(c) / 100).toFixed(2)}`;
  return (
    <>
      <h1>AI cost dashboard</h1>
      <p>Last 30 days: <strong>{$(total)}</strong>. Per-run alert at {$(LIMITS.llmCostPerRunCents.alert)}, hard stop at {$(LIMITS.llmCostPerRunCents.hardStop)}.</p>
      <h2>By day</h2>
      <table><thead><tr><th>Day</th><th>Runs</th><th>Total</th><th>Most expensive run</th></tr></thead>
        <tbody>{daily.map((r) => <tr key={String(r.day)}><td>{String(r.day)}</td><td>{String(r.runs)}</td><td>{$(r.cents)}</td><td className={Number(r.max_cents) > LIMITS.llmCostPerRunCents.alert ? "text-bad" : ""}>{$(r.max_cents)}</td></tr>)}</tbody></table>
      <h2>Top students</h2>
      <table><thead><tr><th>Student</th><th>Runs</th><th>Total</th><th>Avg per run</th></tr></thead>
        <tbody>{top.map((r) => <tr key={String(r.email)}><td>{String(r.email)}</td><td>{String(r.runs)}</td><td>{$(r.cents)}</td><td>{$(r.avg_cents)}</td></tr>)}</tbody></table>
    </>
  );
}
