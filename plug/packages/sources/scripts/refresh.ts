// Manual use only: a real catalog refresh against the curated public boards (read-only listing APIs).
// Usage: pnpm --filter @plug/sources refresh [--all] [--limit N] [--no-community]
// Never submits anything. Needs network access to the ATS listing hosts.
import { closeDb, getDb } from "@plug/db";
import { ensureBoardSources, ensureSource, loadAtsBoards, PoliteFetcher, refreshCatalog, SIMPLIFY_ATTRIBUTION, SIMPLIFY_README_URL } from "../src";

const args = process.argv.slice(2);
const all = args.includes("--all");
const limitIdx = args.indexOf("--limit");
const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : Infinity;

async function main() {
  const db = getDb();
  const boards = loadAtsBoards().filter((b) => all || b.verified).slice(0, limit);
  const ids = await ensureBoardSources(db, boards);
  ids.push(await ensureSource(db, "registry", "Early programs registry", { file: "early-programs.csv" }));
  if (!args.includes("--no-community")) {
    ids.unshift(await ensureSource(db, "community_list", "SimplifyJobs Summer 2027", { url: SIMPLIFY_README_URL, attribution: SIMPLIFY_ATTRIBUTION, use: "coverage and found_first only" }));
  }
  const t0 = Date.now();
  const summary = await refreshCatalog(db, { sourceIds: ids, fetcher: new PoliteFetcher() });
  const mins = ((Date.now() - t0) / 60000).toFixed(1);
  console.log(JSON.stringify({ ...summary, perSource: undefined }, null, 2));
  for (const p of summary.perSource.filter((x) => !x.ok)) console.log(`error  ${p.name}: ${p.error}`);
  console.log(`${summary.sources} sources in ${mins} min, ${(summary.errorRate * 100).toFixed(1)}% errors`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(closeDb);
