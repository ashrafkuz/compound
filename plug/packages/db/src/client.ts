import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

let _sql: postgres.Sql | null = null;
let _db: Db | null = null;

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return url;
}

export function getSql(): postgres.Sql {
  if (!_sql) {
    _sql = postgres(databaseUrl(), {
      max: Number(process.env.DB_POOL_MAX ?? 10),
      onnotice: () => {},
      prepare: !/pooler\.supabase\.com:6543/.test(databaseUrl()),
    });
  }
  return _sql;
}

/** Service-level database (bypasses RLS). Only for the worker, admin paths and auth bootstrap. */
export function getDb(): Db {
  if (!_db) _db = drizzle(getSql(), { schema });
  return _db;
}

export async function closeDb() {
  if (_sql) await _sql.end({ timeout: 5 });
  _sql = null;
  _db = null;
}

/**
 * Run `fn` as the given user with RLS enforced: role `authenticated`, auth.uid() = userId.
 * Every student-facing read and write in the web app goes through this.
 */
export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true)`);
    await tx.execute(sql`set local role authenticated`);
    return fn(tx);
  });
}
