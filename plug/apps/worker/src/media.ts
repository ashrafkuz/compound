import { eq } from "drizzle-orm";
import { schema as s } from "@plug/db";
import type { WorkerDeps } from "./deps";

/** Screenshots go to Storage at screenshots/<userId>/<appId>/<n>.png, numbered across the application's events. */
export async function saveScreenshots(deps: WorkerDeps, userId: string, appId: string, shots: Buffer[]): Promise<string[]> {
  const prior = (await deps.db.select({ p: s.applicationEvents.payload }).from(s.applicationEvents).where(eq(s.applicationEvents.applicationId, appId)))
    .reduce((acc, r) => acc + (Array.isArray(r.p?.screenshots) ? r.p.screenshots.length : 0), 0);
  const paths: string[] = [];
  for (let i = 0; i < shots.length; i++) {
    const path = `${userId}/${appId}/${prior + i + 1}.png`;
    await deps.storage.put("screenshots", path, shots[i]!, "image/png");
    paths.push(path);
  }
  return paths;
}

