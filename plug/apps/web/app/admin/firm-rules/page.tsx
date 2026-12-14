import { asc, eq } from "drizzle-orm";
import { cycleFor } from "@plug/core";
import { getDb } from "@plug/db";
import { firmRules, firms } from "@plug/db/schema";
import { firmRuleAction } from "@/app/actions/admin";

export default async function FirmRules({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const sp = await searchParams;
  const db = getDb();
  const rows = await db.select({ r: firmRules, firm: firms.name }).from(firmRules).innerJoin(firms, eq(firms.id, firmRules.firmId)).orderBy(asc(firms.name));
  const allFirms = await db.select({ id: firms.id, name: firms.name }).from(firms).orderBy(asc(firms.name));
  return (
    <>
      <h1>Firm rules {sp.saved ? <span className="text-ok">saved</span> : null}</h1>
      <table>
        <thead><tr><th>Firm</th><th>Cycle</th><th>Max apps / candidate</th><th>Max roles / cycle</th><th>Notes</th><th>Source</th><th>Verified</th></tr></thead>
        <tbody>{rows.map(({ r, firm }) => <tr key={r.id}><td>{firm}</td><td>{r.cycle}</td><td>{r.maxAppsPerCandidate ?? ""}</td><td>{r.maxRolesPerCycle ?? ""}</td><td>{r.notes}</td><td>{r.sourceUrl ? <a className="link" href={r.sourceUrl}>link</a> : ""}</td><td>{r.verifiedAt?.slice(0, 10)}</td></tr>)}</tbody>
      </table>
      <h2>Add or update</h2>
      <form action={firmRuleAction} className="grid max-w-3xl gap-2 md:grid-cols-3">
        <label>Firm<select name="firmId">{allFirms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label>Cycle<input name="cycle" defaultValue={cycleFor()} /></label>
        <label>Max apps per candidate<input type="number" name="maxApps" min={1} /></label>
        <label>Max roles per cycle<input type="number" name="maxRoles" min={1} /></label>
        <label className="md:col-span-2">Source URL<input name="sourceUrl" /></label>
        <label className="md:col-span-3">Notes<input name="notes" /></label>
        <button className="min-h-[44px] rounded bg-ink px-4 text-paper">Save rule</button>
      </form>
    </>
  );
}
