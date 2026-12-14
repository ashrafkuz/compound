import { desc, eq } from "drizzle-orm";
import { getDb } from "@plug/db";
import { runs, users } from "@plug/db/schema";

export default async function Runs({ searchParams }: { searchParams: Promise<{ failed?: string }> }) {
  const sp = await searchParams;
  const db = getDb();
  const base = db.select({ r: runs, email: users.email }).from(runs).innerJoin(users, eq(users.id, runs.userId));
  const rows = await (sp.failed ? base.where(eq(runs.status, "failed")) : base).orderBy(desc(runs.startedAt)).limit(200);
  return (
    <>
      <h1>Run monitor</h1>
      <p><a className="link" href="/admin/runs">all</a> · <a className="link" href="/admin/runs?failed=1">failed only</a></p>
      <table>
        <thead><tr><th>Started</th><th>User</th><th>Status</th><th>Duration</th><th>Cost</th><th>Summary</th><th>Error</th></tr></thead>
        <tbody>{rows.map(({ r, email }) => (
          <tr key={r.id}><td>{r.startedAt.slice(0, 16)}</td><td>{email}</td><td className={r.status === "failed" ? "text-bad" : ""}>{r.status}</td><td>{r.finishedAt ? `${Math.round((new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000)}s` : ""}</td><td>${(Number(r.costCents) / 100).toFixed(3)}</td><td><pre className="max-w-md overflow-x-auto text-xs">{JSON.stringify(r.summary).slice(0, 300)}</pre></td><td className="max-w-xs">{r.error}</td></tr>
        ))}</tbody>
      </table>
    </>
  );
}
