import { desc } from "drizzle-orm";
import { getDb } from "@plug/db";
import { sources } from "@plug/db/schema";

export default async function Sources() {
  const rows = await getDb().select().from(sources).orderBy(desc(sources.lastRunAt));
  const errs = rows.filter((r) => r.lastStatus && r.lastStatus !== "ok").length;
  return (
    <>
      <h1>Source health</h1>
      <p>{rows.length} sources, {errs} with errors on the last run ({rows.length ? ((errs / rows.length) * 100).toFixed(1) : 0}%).</p>
      <table>
        <thead><tr><th>Name</th><th>Kind</th><th>Active</th><th>Last run</th><th>Status</th><th>Records</th><th>Error</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}><td>{r.name}</td><td>{r.kind}</td><td>{r.active ? "yes" : "no"}</td><td>{r.lastRunAt?.slice(0, 16) ?? "never"}</td><td className={r.lastStatus && r.lastStatus !== "ok" ? "text-bad" : ""}>{r.lastStatus ?? ""}</td><td>{r.lastCount ?? ""}</td><td className="max-w-xs truncate">{r.lastError ?? ""}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
