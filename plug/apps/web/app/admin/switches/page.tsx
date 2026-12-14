import { asc, eq } from "drizzle-orm";
import { env } from "@plug/core";
import { getDb } from "@plug/db";
import { firms, killSwitches, users } from "@plug/db/schema";
import { killSwitchAction } from "@/app/actions/admin";

const ATS = ["greenhouse", "lever", "ashby", "smartrecruiters", "workday", "icims", "taleo", "successfactors", "other"];

function Toggle({ scope, k, enabled, label }: { scope: string; k: string; enabled: boolean; label: string }) {
  return (
    <form action={killSwitchAction} className="flex items-center gap-3 border-b border-line py-1">
      <input type="hidden" name="scope" value={scope} />
      <input type="hidden" name="key" value={k} />
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      <span className="flex-1">{label}</span>
      <span data-testid={`switch-state-${scope}-${k}`} className={enabled ? "font-bold text-bad" : "text-ok"}>{enabled ? "KILLED" : "on"}</span>
      <button className="min-h-[44px] rounded-[12px] border border-ink px-3" data-testid={`switch-${scope}-${k}`}>{enabled ? "Restore auto-submit" : "Kill auto-submit"}</button>
    </form>
  );
}

export default async function Switches({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const sp = await searchParams;
  const db = getDb();
  const all = await db.select().from(killSwitches);
  const on = (scope: string, key: string) => all.some((s) => s.scope === scope && s.key === key && s.enabled);
  const firmRows = await db.select({ id: firms.id, name: firms.name }).from(firms).orderBy(asc(firms.name));
  const userSwitches = all.filter((s) => s.scope === "user");
  const userEmails = userSwitches.length ? await db.select({ id: users.id, email: users.email }).from(users) : [];
  return (
    <>
      <h1>Kill switches {sp.saved ? <span className="text-ok">saved ({sp.saved})</span> : null}</h1>
      <p>Checked inside the submit job right before every click. AUTO_SUBMIT_GLOBAL_ENABLED env: <strong>{env.autoSubmitGlobalEnabled ? "true" : "false (everything is off)"}</strong>.</p>
      <section className="max-w-2xl">
        <h2>Global</h2>
        <Toggle scope="global" k="*" enabled={on("global", "*")} label="All auto-submits" />
      </section>
      <section className="max-w-2xl">
        <h2>Per ATS</h2>
        {ATS.map((a) => <Toggle key={a} scope="ats" k={a} enabled={on("ats", a)} label={a} />)}
      </section>
      <section className="max-w-2xl">
        <h2>Per firm</h2>
        {firmRows.map((f) => <Toggle key={f.id} scope="firm" k={f.id} enabled={on("firm", f.id)} label={f.name} />)}
      </section>
      <section className="max-w-2xl">
        <h2>Per user</h2>
        {userSwitches.map((s) => <Toggle key={s.key} scope="user" k={s.key} enabled={s.enabled} label={userEmails.find((u) => u.id === s.key)?.email ?? s.key} />)}
        <form action={killSwitchAction} className="mt-2 flex gap-2">
          <input type="hidden" name="scope" value="user" />
          <input type="hidden" name="enabled" value="true" />
          <input name="key" placeholder="user id" className="max-w-xs" />
          <button className="rounded border border-ink px-3">Kill for user</button>
        </form>
        <p className="text-muted">Per-user switches can also be set from Users.</p>
      </section>
    </>
  );
}
