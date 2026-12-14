import { and, eq, like } from "drizzle-orm";
import { getDb } from "./client";
import { blobs } from "./schema";

export type Bucket = "resumes" | "screenshots" | "inbound" | "recordings" | "exports";

export interface Storage {
  put(bucket: Bucket, path: string, data: Buffer, contentType?: string): Promise<void>;
  get(bucket: Bucket, path: string): Promise<{ data: Buffer; contentType?: string } | null>;
  remove(bucket: Bucket, paths: string[]): Promise<void>;
  removePrefix(bucket: Bucket, prefix: string): Promise<void>;
}

/** Stores files in Postgres (private by construction). Used locally, in tests, and as the default. */
export class DbStorage implements Storage {
  async put(bucket: Bucket, path: string, data: Buffer, contentType?: string) {
    await getDb().insert(blobs).values({ bucket, path, data, contentType }).onConflictDoUpdate({ target: [blobs.bucket, blobs.path], set: { data, contentType } });
  }
  async get(bucket: Bucket, path: string) {
    const [row] = await getDb().select().from(blobs).where(and(eq(blobs.bucket, bucket), eq(blobs.path, path)));
    return row ? { data: Buffer.from(row.data), contentType: row.contentType ?? undefined } : null;
  }
  async remove(bucket: Bucket, paths: string[]) {
    for (const p of paths) await getDb().delete(blobs).where(and(eq(blobs.bucket, bucket), eq(blobs.path, p)));
  }
  async removePrefix(bucket: Bucket, prefix: string) {
    await getDb().delete(blobs).where(and(eq(blobs.bucket, bucket), like(blobs.path, `${prefix}%`)));
  }
}

/** Supabase Storage over its REST API with the service role key. Buckets must be private. */
export class SupabaseStorage implements Storage {
  constructor(private url: string, private serviceKey: string) {}
  private h(extra: Record<string, string> = {}) {
    return { Authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, ...extra };
  }
  async put(bucket: Bucket, path: string, data: Buffer, contentType = "application/octet-stream") {
    const r = await fetch(`${this.url}/storage/v1/object/${bucket}/${path}`, { method: "POST", headers: this.h({ "Content-Type": contentType, "x-upsert": "true" }), body: new Uint8Array(data) });
    if (!r.ok) throw new Error(`storage put ${r.status}: ${await r.text()}`);
  }
  async get(bucket: Bucket, path: string) {
    const r = await fetch(`${this.url}/storage/v1/object/${bucket}/${path}`, { headers: this.h() });
    if (r.status === 404 || r.status === 400) return null;
    if (!r.ok) throw new Error(`storage get ${r.status}`);
    return { data: Buffer.from(await r.arrayBuffer()), contentType: r.headers.get("content-type") ?? undefined };
  }
  async remove(bucket: Bucket, paths: string[]) {
    if (!paths.length) return;
    await fetch(`${this.url}/storage/v1/object/${bucket}`, { method: "DELETE", headers: this.h({ "Content-Type": "application/json" }), body: JSON.stringify({ prefixes: paths }) });
  }
  async removePrefix(bucket: Bucket, prefix: string) {
    const r = await fetch(`${this.url}/storage/v1/object/list/${bucket}`, { method: "POST", headers: this.h({ "Content-Type": "application/json" }), body: JSON.stringify({ prefix, limit: 1000 }) });
    if (!r.ok) return;
    const items = (await r.json()) as Array<{ name: string }>;
    await this.remove(bucket, items.map((i) => `${prefix.replace(/\/?$/, "/")}${i.name}`));
  }
}

let _storage: Storage | null = null;
export function getStorage(): Storage {
  if (_storage) return _storage;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  _storage = process.env.STORAGE_DRIVER !== "db" && url && key ? new SupabaseStorage(url, key) : new DbStorage();
  return _storage;
}
export function setStorage(s: Storage | null) { _storage = s; }
