import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, getDb, resetTestDb, schema as s } from "@plug/db";
import { ensureDefaultSources, loadAtsBoards } from "../src";

describe("ensureDefaultSources", () => {
  beforeEach(async () => { await resetTestDb(); });
  afterAll(async () => { await closeDb(); });

  it("registers verified boards, the registry and the community list, and is idempotent", async () => {
    const db = getDb();
    const first = await ensureDefaultSources(db);
    const verified = loadAtsBoards().filter((b) => b.verified).length;
    expect(first).toHaveLength(verified + 2);
    const second = await ensureDefaultSources(db);
    expect(new Set(second)).toEqual(new Set(first));
    const ats = await db.select().from(s.sources).where(eq(s.sources.kind, "ats_api"));
    expect(ats.length).toBeGreaterThanOrEqual(verified);
  });
});
