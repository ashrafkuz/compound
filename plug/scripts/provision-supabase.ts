/**
 * One-time production setup against a Supabase project:
 *   1. applies every migration in packages/db/migrations to DATABASE_URL
 *   2. seeds plans (no synthetic students in production)
 *   3. creates the private Storage buckets (resumes, screenshots, inbound, recordings, exports)
 *
 * Usage: DATABASE_URL=... NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/provision-supabase.ts
 */
import { migrate } from "../packages/db/src/migrate";
import { getDb, closeDb } from "../packages/db/src/client";
import { plans } from "../packages/db/src/schema";
import { PLANS } from "../packages/core/src/config/plans";

const url = process.env.DATABASE_URL;
const sb = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !sb || !key) throw new Error("Set DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");

await migrate(url);
for (const p of Object.values(PLANS)) {
  await getDb().insert(plans).values({ code: p.code, name: p.name, priceCents: p.priceCents, seasonMonths: p.seasonMonths, features: p.features })
    .onConflictDoUpdate({ target: plans.code, set: { name: p.name, priceCents: p.priceCents, features: p.features } });
}
await closeDb();

for (const bucket of ["resumes", "screenshots", "inbound", "recordings", "exports"]) {
  const r = await fetch(`${sb}/storage/v1/bucket`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ id: bucket, name: bucket, public: false, file_size_limit: bucket === "resumes" ? 5 * 1024 * 1024 : null }),
  });
  console.log(`bucket ${bucket}: ${r.ok ? "created" : (await r.text()).slice(0, 120)}`);
}
console.log("Supabase is ready for Plug.");
