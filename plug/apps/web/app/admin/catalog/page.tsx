import Link from "next/link";
import { desc, eq, ilike, or } from "drizzle-orm";
import { PROGRAM_TYPES, INDUSTRIES } from "@plug/core";
import { getDb } from "@plug/db";
import { firms, programCycles, programs, qaItems } from "@plug/db/schema";
import { addCycleAction, qaDecisionAction, saveProgramAction } from "@/app/actions/admin";

const dt = (s: string | null) => (s ? s.slice(0, 10) : "");

export default async function Catalog({ searchParams }: { searchParams: Promise<{ q?: string; edit?: string; saved?: string; status?: string }> }) {
  const sp = await searchParams;
  const db = getDb();
  const qa = await db.select({ q: qaItems, title: programs.title, firm: firms.name, confidence: programs.confidence, url: programs.applyUrl }).from(qaItems).innerJoin(programs, eq(programs.id, qaItems.programId)).innerJoin(firms, eq(firms.id, programs.firmId)).where(eq(qaItems.status, "open")).orderBy(qaItems.createdAt).limit(100);
  const where = sp.q ? or(ilike(programs.title, `%${sp.q}%`), ilike(firms.name, `%${sp.q}%`)) : sp.status ? eq(programs.status, sp.status as "live") : undefined;
  const base = db.select({ p: programs, firm: firms.name }).from(programs).innerJoin(firms, eq(firms.id, programs.firmId));
  const list = await (where ? base.where(where) : base).orderBy(desc(programs.updatedAt)).limit(100);
  const editing = sp.edit ? (await db.select().from(programs).where(eq(programs.id, sp.edit)))[0] : undefined;
  const cycles = editing ? await db.select().from(programCycles).where(eq(programCycles.programKey, editing.programKey)) : [];
  return (
    <>
      <h1>Catalog</h1>
      <section>
        <h2>QA queue ({qa.length})</h2>
        <table>
          <thead><tr><th>Firm</th><th>Program</th><th>Reason</th><th>Confidence</th><th>Diff</th><th></th></tr></thead>
          <tbody>
            {qa.map((r) => (
              <tr key={r.q.id}>
                <td>{r.firm}</td><td><a href={r.url} target="_blank" rel="noreferrer" className="link">{r.title}</a> <Link href={`/admin/catalog?edit=${r.q.programId}`} className="link">edit</Link></td><td>{r.q.reason}</td><td>{Number(r.confidence).toFixed(2)}</td>
                <td><pre className="max-w-sm overflow-x-auto text-xs">{r.q.diff ? JSON.stringify(r.q.diff, null, 1).slice(0, 400) : ""}</pre></td>
                <td className="whitespace-nowrap">
                  <form action={qaDecisionAction} className="inline"><input type="hidden" name="id" value={r.q.id} /><button name="decision" value="approved" className="mr-2 min-h-[36px] rounded border border-ink px-2">Approve</button><button name="decision" value="rejected" className="min-h-[36px] rounded border border-line px-2">Reject</button></form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {editing ? (
        <section className="rounded-[12px] border border-ink p-4">
          <h2>Edit program {sp.saved ? <span className="text-ok">saved</span> : null}</h2>
          <form action={saveProgramAction} className="grid gap-2 md:grid-cols-3">
            <input type="hidden" name="id" value={editing.id} />
            <label className="md:col-span-2">Title<input name="title" defaultValue={editing.title} /></label>
            <label>Status<select name="status" defaultValue={editing.status}><option>draft</option><option>live</option><option>closed</option></select></label>
            <label>Type<select name="programType" defaultValue={editing.programType}>{PROGRAM_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Track<select name="track" defaultValue={editing.track ?? ""}><option value="">none</option>{INDUSTRIES.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Work auth<select name="workAuthRule" defaultValue={editing.workAuthRule}><option>any</option><option>no_sponsorship</option><option>require_us_person</option><option>unknown</option></select></label>
            <label>Locations (comma)<input name="locations" defaultValue={editing.locations.join(", ")} /></label>
            <label>Class years (comma, 1-5)<input name="classYears" defaultValue={editing.classYears.join(", ")} /></label>
            <label>Eligibility groups (comma)<input name="eligibilityGroups" defaultValue={editing.eligibilityGroups.join(", ")} /></label>
            <label>Opens<input type="date" name="opensAt" defaultValue={dt(editing.opensAt)} /></label>
            <label>Closes<input type="date" name="closesAt" defaultValue={dt(editing.closesAt)} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" name="rolling" defaultChecked={editing.rolling} />Rolling</label>
            <label className="md:col-span-3">Apply URL<input name="applyUrl" defaultValue={editing.applyUrl} /></label>
            <button className="min-h-[44px] rounded bg-ink px-4 text-paper md:col-span-1">Save program</button>
          </form>
          <h2 className="mt-4">Past cycles ({editing.programKey})</h2>
          <table><tbody>{cycles.map((c) => <tr key={c.id}><td>{c.cycle}</td><td>opened {dt(c.openedAt)}</td><td>closed {dt(c.closedAt)}</td></tr>)}</tbody></table>
          <form action={addCycleAction} className="mt-2 flex flex-wrap items-end gap-2">
            <input type="hidden" name="programKey" value={editing.programKey} />
            <label>Cycle<input name="cycle" placeholder="2026" className="w-24" /></label>
            <label>Opened<input type="date" name="openedAt" /></label>
            <label>Closed<input type="date" name="closedAt" /></label>
            <button className="min-h-[44px] rounded border border-ink px-3">Add cycle</button>
          </form>
        </section>
      ) : null}

      <section>
        <h2>Programs</h2>
        <form className="mb-2 flex gap-2" action="/admin/catalog"><input name="q" defaultValue={sp.q} placeholder="Search title or firm" className="max-w-xs" /><select name="status" defaultValue={sp.status ?? ""} className="max-w-[140px]"><option value="">any status</option><option>draft</option><option>live</option><option>closed</option></select><button className="rounded border border-ink px-3">Search</button></form>
        <table>
          <thead><tr><th>Firm</th><th>Title</th><th>Type</th><th>Status</th><th>Closes</th><th>Conf.</th><th></th></tr></thead>
          <tbody>{list.map((r) => <tr key={r.p.id}><td>{r.firm}</td><td>{r.p.title}</td><td>{r.p.programType}</td><td>{r.p.status}</td><td>{dt(r.p.closesAt)}</td><td>{Number(r.p.confidence).toFixed(2)}</td><td><Link href={`/admin/catalog?edit=${r.p.id}`} className="link">edit</Link></td></tr>)}</tbody>
        </table>
      </section>
    </>
  );
}
