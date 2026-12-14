import { desc, eq } from "drizzle-orm";
import { getDb } from "@plug/db";
import { passes, users } from "@plug/db/schema";
import { refundAction } from "@/app/actions/admin";
import { stripeConfigured } from "@/lib/billing";

export default async function Passes({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const sp = await searchParams;
  const rows = await getDb().select({ p: passes, email: users.email }).from(passes).innerJoin(users, eq(users.id, passes.userId)).orderBy(desc(passes.createdAt)).limit(200);
  return (
    <>
      <h1>Passes and refunds</h1>
      <p>Stripe: {stripeConfigured() ? "configured (refunds go through Stripe)" : "not configured (refunds only mark the pass)"}</p>
      {sp.msg ? <p className="text-ok">{sp.msg}</p> : null}
      <table>
        <thead><tr><th>Created</th><th>Student</th><th>Plan</th><th>Starts</th><th>Ends</th><th>Source</th><th>Refunded</th><th></th></tr></thead>
        <tbody>{rows.map(({ p, email }) => (
          <tr key={p.id}><td>{p.createdAt.slice(0, 10)}</td><td>{email}</td><td>{p.planCode}</td><td>{p.startsAt.slice(0, 10)}</td><td>{p.endsAt.slice(0, 10)}</td><td>{p.promo ?? (p.stripeSessionId?.startsWith("sim_") ? "simulated" : p.stripeSessionId ? "stripe" : "")}</td><td>{p.refundedAt?.slice(0, 10) ?? ""}</td>
            <td>{!p.refundedAt ? <form action={refundAction}><input type="hidden" name="passId" value={p.id} /><button className="rounded border border-bad px-2 text-bad">Refund</button></form> : null}</td></tr>
        ))}</tbody>
      </table>
    </>
  );
}
