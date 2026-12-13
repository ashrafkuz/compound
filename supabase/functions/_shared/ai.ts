// The one place that talks to AI providers, so they can be swapped.
// Milestone 2 needs embeddings only; chat models arrive with matching (milestone 4).

export interface EmbedResult {
  vectors: number[][];
  tokens: number;
  costCents: number;
}

export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[], kind: 'document' | 'query'): Promise<EmbedResult>;
}

export class AiResponseError extends Error {}

export interface VoyageOptions {
  apiKey: string;
  model?: string;
  dimensions?: number;
  /** Price in US cents per million tokens. Check it against Voyage's pricing page. */
  centsPerMillionTokens?: number;
  fetch?: typeof fetch;
  /** Inputs per request. Voyage allows 1,000 and 1M tokens for the lite models; we stay well under both. */
  batchSize?: number;
}

/** Voyage AI embeddings over its REST API (POST /v1/embeddings). */
/** 512 dimensions stored as half precision: about a quarter of the space of 1024 full-precision floats.
 *  Must match `halfvec(512)` in the database (migration 0002). */
export const EMBED_DIMENSIONS = 512;

export class VoyageEmbedder implements Embedder {
  readonly model: string;
  readonly dimensions: number;
  private readonly cents: number;
  private readonly f: typeof fetch;
  private readonly batchSize: number;

  constructor(private readonly opts: VoyageOptions) {
    this.model = opts.model ?? 'voyage-4-lite';
    this.dimensions = opts.dimensions ?? EMBED_DIMENSIONS;
    this.cents = opts.centsPerMillionTokens ?? 2;
    this.f = opts.fetch ?? fetch;
    this.batchSize = opts.batchSize ?? 128;
  }

  async embed(texts: string[], kind: 'document' | 'query'): Promise<EmbedResult> {
    const vectors: number[][] = [];
    let tokens = 0;
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      const r = await this.call(batch, kind).catch(async (e) => {
        // Retry once on a bad response or a network blip, then give up (spec: retry once, then nothing).
        if (e instanceof AiResponseError || e instanceof TypeError) return this.call(batch, kind);
        throw e;
      });
      vectors.push(...r.vectors);
      tokens += r.tokens;
    }
    return { vectors, tokens, costCents: (tokens / 1_000_000) * this.cents };
  }

  private async call(input: string[], kind: 'document' | 'query'): Promise<{ vectors: number[][]; tokens: number }> {
    const res = await this.f('https://api.voyageai.com/v1/embeddings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.opts.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input, model: this.model, input_type: kind, output_dimension: this.dimensions, truncation: true }),
    });
    if (res.status === 429 || res.status >= 500) throw new AiResponseError(`Voyage returned ${res.status}.`);
    if (!res.ok) throw new Error(`Voyage returned ${res.status}.`);
    return validateEmbedResponse(await res.json(), input.length, this.dimensions);
  }
}

/** Checks an embeddings response before anything uses it. */
export function validateEmbedResponse(body: unknown, expected: number, dimensions: number): { vectors: number[][]; tokens: number } {
  const b = body as { data?: unknown; usage?: { total_tokens?: unknown } };
  if (!Array.isArray(b?.data) || b.data.length !== expected) throw new AiResponseError('Wrong number of embeddings.');
  const vectors: number[][] = new Array(expected);
  for (const item of b.data as { index?: unknown; embedding?: unknown }[]) {
    const idx = item?.index;
    const v = item?.embedding;
    if (typeof idx !== 'number' || idx < 0 || idx >= expected || vectors[idx]) throw new AiResponseError('Bad embedding index.');
    if (!Array.isArray(v) || v.length !== dimensions || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
      throw new AiResponseError('Bad embedding vector.');
    }
    vectors[idx] = v as number[];
  }
  const tokens = Number(b.usage?.total_tokens ?? 0);
  return { vectors, tokens: Number.isFinite(tokens) ? tokens : 0 };
}
