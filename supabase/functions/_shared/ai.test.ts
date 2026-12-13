import { describe, expect, it } from 'vitest';
import { AiResponseError, VoyageEmbedder, validateEmbedResponse } from './ai.ts';

const ok = (n: number, dims = 4) => ({
  data: Array.from({ length: n }, (_, i) => ({ index: i, embedding: Array(dims).fill(0.5) })),
  usage: { total_tokens: 1_000_000 },
});

describe('validateEmbedResponse', () => {
  it('accepts a well-formed response', () => {
    expect(validateEmbedResponse(ok(2), 2, 4).vectors).toHaveLength(2);
  });
  it('rejects wrong counts, sizes and values', () => {
    expect(() => validateEmbedResponse(ok(1), 2, 4)).toThrow(AiResponseError);
    expect(() => validateEmbedResponse(ok(2, 3), 2, 4)).toThrow(AiResponseError);
    const bad = ok(1);
    bad.data[0]!.embedding[0] = Number.NaN;
    expect(() => validateEmbedResponse(bad, 1, 4)).toThrow(AiResponseError);
    expect(() => validateEmbedResponse({}, 1, 4)).toThrow(AiResponseError);
  });
});

describe('VoyageEmbedder', () => {
  it('sends the documented request and prices by tokens', async () => {
    let sent: Record<string, unknown> = {};
    const f = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify(ok(2)), { status: 200 });
    }) as typeof fetch;
    const e = new VoyageEmbedder({ apiKey: 'k', dimensions: 4, centsPerMillionTokens: 2, fetch: f });
    const r = await e.embed(['a', 'b'], 'document');
    expect(sent).toMatchObject({ model: 'voyage-4-lite', input_type: 'document', output_dimension: 4, input: ['a', 'b'] });
    expect(r.costCents).toBe(2);
  });

  it('retries a bad response once, then gives up', async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;
    const e = new VoyageEmbedder({ apiKey: 'k', dimensions: 4, fetch: f });
    await expect(e.embed(['a'], 'document')).rejects.toThrow(AiResponseError);
    expect(calls).toBe(2);
  });

  it('batches large inputs', async () => {
    let calls = 0;
    const f = (async (_u: string, init: RequestInit) => {
      calls++;
      const n = (JSON.parse(String(init.body)).input as string[]).length;
      return new Response(JSON.stringify(ok(n)), { status: 200 });
    }) as typeof fetch;
    const r = await new VoyageEmbedder({ apiKey: 'k', dimensions: 4, fetch: f, batchSize: 10 }).embed(Array(25).fill('x'), 'document');
    expect(calls).toBe(3);
    expect(r.vectors).toHaveLength(25);
  });
});

import { readFileSync } from 'node:fs';
import { EMBED_DIMENSIONS } from './ai.ts';

describe('embedding size', () => {
  it('matches the database column', () => {
    const sql = readFileSync(new URL('../../migrations/0002_smaller_embeddings.sql', import.meta.url), 'utf8');
    expect(sql).toContain(`halfvec(${EMBED_DIMENSIONS})`);
    expect(new VoyageEmbedder({ apiKey: 'k' }).dimensions).toBe(EMBED_DIMENSIONS);
  });
});
