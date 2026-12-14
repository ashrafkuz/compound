/** pg-boss producer. Lazily started singleton; queues are created before the first send. */
import { env, log } from "@plug/core";
import type { JobName } from "@plug/core";

type Boss = { start(): Promise<unknown>; createQueue(name: string): Promise<void>; send(name: string, data: object, opts?: object): Promise<string | null>; on(ev: string, fn: (e: unknown) => void): void };

const g = globalThis as unknown as { __plugBoss?: Promise<Boss>; __plugQueues?: Set<string> };

async function boss(): Promise<Boss> {
  if (!g.__plugBoss) {
    g.__plugBoss = (async () => {
      const mod = (await import("pg-boss")) as unknown as { default: new (o: object) => Boss };
      const Ctor = mod.default;
      const b = new Ctor({ connectionString: process.env.DATABASE_URL, max: 2 });
      b.on("error", (e) => log.warn("pg-boss error", { error: String(e) }));
      await b.start();
      return b;
    })().catch((e) => {
      g.__plugBoss = undefined;
      throw e;
    });
  }
  return g.__plugBoss;
}

export interface EnqueueResult {
  ok: boolean;
  id?: string | null;
  error?: string;
}

/**
 * Enqueue a job. In local dev the worker may not be running (or pg-boss may not be set up yet);
 * errors are swallowed there and reported as ok: false so the UI can say "Plug starts looking tonight".
 */
export async function enqueue(name: JobName, data: object, opts: object = {}): Promise<EnqueueResult> {
  try {
    const b = await boss();
    g.__plugQueues = g.__plugQueues ?? new Set();
    if (!g.__plugQueues.has(name)) {
      await b.createQueue(name).catch(() => {});
      g.__plugQueues.add(name);
    }
    const id = await b.send(name, data, opts);
    return { ok: true, id };
  } catch (e) {
    log.warn("enqueue failed", { job: name, error: String(e) });
    if (env.environment !== "local") throw e;
    return { ok: false, error: String(e) };
  }
}
