import { desc } from "drizzle-orm";
import { env } from "@plug/core";
import { getDb } from "@plug/db";
import { sponsors } from "@plug/db/schema";
import { createSponsorAction } from "@/app/actions/admin";

export default async function Sponsors({ searchParams }: { searchParams: Promise<{ created?: string; error?: string }> }) {
  const sp = await searchParams;
  const rows = await getDb().select().from(sponsors).orderBy(desc(sponsors.createdAt));
  return (
    <>
      <h1>Sponsors</h1>
      {sp.created ? <p className="text-ok">Created. Redemption link: {env.appUrl}/redeem/{sp.created}</p> : null}
      {sp.error ? <p className="text-bad">Name, kind and seats are required.</p> : null}
      <form action={createSponsorAction} className="grid max-w-3xl gap-2 md:grid-cols-3">
        <label>Name<input name="name" required /></label>
        <label>Kind<select name="kind"><option value="club">club</option><option value="program">program</option><option value="career_center">career_center</option></select></label>
        <label>Seats<input type="number" name="seats" min={1} required /></label>
        <label>Contact email<input type="email" name="contactEmail" /></label>
        <label>Code (optional)<input name="code" placeholder="auto" /></label>
        <button className="min-h-[44px] self-end rounded bg-ink px-4 text-paper">Create sponsor</button>
      </form>
      <table>
        <thead><tr><th>Name</th><th>Kind</th><th>Code</th><th>Seats used</th><th>Link</th></tr></thead>
        <tbody>{rows.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.kind}</td><td className="font-mono">{s.code}</td><td>{s.seatsUsed} / {s.seatsBought}</td><td className="font-mono text-xs">/redeem/{s.code}</td></tr>)}</tbody>
      </table>
    </>
  );
}
