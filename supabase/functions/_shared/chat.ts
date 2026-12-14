// Chat models, behind one interface so the provider can be swapped and tests can use a fake.
// Ashraf's choice (Dec 2026): Claude Haiku 5.5 judges candidates, Claude Sonnet 5.5 makes the final check.
// Phase 2: Haiku also detects briefs, extracts requirements and makes the first-pass classification;
// Sonnet verifies every Reuse or Adapt recommendation before the student sees it, and writes the starting draft.
// Anthropic's commercial API terms: inputs and outputs are not used to train models.
import Anthropic from '@anthropic-ai/sdk';

/** judge, detect, extract, classify: Haiku. check, verify, draft: Sonnet. */
export type ChatRole = 'judge' | 'check' | 'detect' | 'extract' | 'classify' | 'verify' | 'draft';

/** Roles that run on the stronger model. */
export const STRONG_ROLES: ReadonlySet<ChatRole> = new Set(['check', 'verify', 'draft']);

export interface ChatRequest {
  role: ChatRole;
  system: string;
  user: string;
  /** JSON schema for structured output (output_config.format). */
  schema: Record<string, unknown>;
  maxTokens: number;
}

export interface ChatResult {
  /** Parsed JSON, or null when the model refused, was cut off, or sent no JSON. Still to be validated. */
  json: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  stopReason: string | null;
}

export interface Chat {
  complete(req: ChatRequest): Promise<ChatResult>;
}

export const JUDGE_MODEL = 'claude-haiku-5-5';
export const CHECK_MODEL = 'claude-sonnet-5-5';

/** US cents per million tokens, from Anthropic's price list as of Dec 2026. Check before changing models. */
export const PRICES: Record<string, { input: number; output: number }> = {
  'claude-haiku-5-5': { input: 10, output: 50 }, // $0.10 / $0.50 (prompts under 100K tokens)
  'claude-sonnet-5-5': { input: 200, output: 1000 }, // $2 / $10
  'claude-sonnet-5': { input: 200, output: 1000 }, // possible refusal fallback for Sonnet 5.5
  'claude-opus-5-5': { input: 400, output: 2000 }, // possible refusal fallback ("default" routing)
};

export function costCents(model: string, inputTokens: number, outputTokens: number): number {
  // Unknown model (a fallback we did not list): price it as Opus so the budget errs on the safe side.
  const p = PRICES[model] ?? PRICES['claude-opus-5-5']!;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Reads the JSON answer out of a Messages response. Thinking and fallback blocks are skipped. */
export function readJson(stopReason: string | null | undefined, content: { type: string; text?: string }[]): unknown {
  if (stopReason !== 'end_turn' && stopReason !== 'stop_sequence') return null; // refusal, max_tokens, ...
  const texts = content.filter((b) => b.type === 'text' && typeof b.text === 'string');
  const last = texts[texts.length - 1]?.text;
  if (!last) return null;
  try {
    return JSON.parse(last);
  } catch {
    return null;
  }
}

function tokens(u: Usage | undefined): { input: number; output: number } {
  const input = (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0);
  return { input, output: u?.output_tokens ?? 0 };
}

export class AnthropicChat implements Chat {
  private readonly client: Anthropic;

  constructor(apiKey: string, opts: { fetch?: typeof fetch } = {}) {
    this.client = new Anthropic({ apiKey, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
  }

  async complete(req: ChatRequest): Promise<ChatResult> {
    const format = { type: 'json_schema' as const, schema: req.schema };
    if (!STRONG_ROLES.has(req.role)) {
      const r = await this.client.messages.create({
        model: JUDGE_MODEL,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
        output_config: { effort: 'low', format },
      });
      const t = tokens(r.usage as Usage);
      return { json: readJson(r.stop_reason, r.content as { type: string; text?: string }[]), model: r.model, inputTokens: t.input, outputTokens: t.output, costCents: costCents(r.model, t.input, t.output), stopReason: r.stop_reason };
    }
    // Final check and verification on Sonnet 5.5. If its safety classifiers decline, the API re-runs the request on a
    // fallback model chosen by refusal category, inside the same call.
    const r = await this.client.beta.messages.create({
      model: CHECK_MODEL,
      max_tokens: req.maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: req.system,
      messages: [{ role: 'user', content: req.user }],
      output_config: { effort: 'low', format },
    });
    const t = tokens(r.usage as Usage);
    return { json: readJson(r.stop_reason, r.content as { type: string; text?: string }[]), model: r.model, inputTokens: t.input, outputTokens: t.output, costCents: costCents(r.model, t.input, t.output), stopReason: r.stop_reason };
  }
}
