import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(here, "..", "migrations");

export async function migrate(url: string, log = console.log): Promise<string[]> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`create table if not exists _plug_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await sql<{ name: string }[]>`select name from _plug_migrations`).map((r) => r.name));
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    const applied: string[] = [];
    for (const f of files) {
      if (done.has(f)) continue;
      const body = readFileSync(join(MIGRATIONS_DIR, f), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into _plug_migrations (name) values (${f})`;
      });
      log(`applied ${f}`);
      applied.push(f);
    }
    return applied;
  } finally {
    await sql.end();
  }
}

/** Drop and recreate a database (local and test only). */
export async function recreateDatabase(url: string) {
  const u = new URL(url);
  const name = u.pathname.slice(1);
  if (!/^plug(_[a-z0-9_]+)?$/.test(name)) throw new Error(`refusing to recreate database "${name}"`);
  if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) throw new Error("recreateDatabase only runs against localhost");
  u.pathname = "/postgres";
  const admin = postgres(u.toString(), { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
    await admin.unsafe(`create database "${name}"`);
  } finally {
    await admin.end();
  }
}
