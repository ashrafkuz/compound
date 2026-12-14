import { z } from "zod/v4";
import { MODELS, MODEL_PRICES, type ModelTier } from "../config/models";

export interface LlmUsage { inputTokens: number; outputTokens: number; cacheReadTokens: number; costCents: number; model: string }

export interface LlmJsonRequest<T> {
  /** Stable task name, e.g. "resume.parse". Used for logging, cost attribution and the fake provider. */
  task: string;
  tier: ModelTier;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  /** Cache the system prompt (long shared prompts). */
  cacheSystem?: boolean;
  /** Arbitrary structured input, handed to fake handlers so they don't need to parse the prompt. */
  input?: unknown;
  /** Optional files (e.g. a PDF resume) sent as document content blocks before the prompt text. */
  documents?: Array<{ mime: string; data: string /* base64 */ }>;
}

export interface LlmTextRequest extends Omit<LlmJsonRequest<string>, "schema"> {}

export interface LlmClient {
  readonly provider: "anthropic" | "fake";
  json<T>(req: LlmJsonRequest<T>): Promise<{ data: T; usage: LlmUsage }>;
  text(req: LlmTextRequest): Promise<{ text: string; usage: LlmUsage }>;
}

export function priceCents(model: string, inputTokens: number, outputTokens: number, cacheReadTokens = 0): number {
  const p = MODEL_PRICES[model];
  if (!p) return 0;
  return ((inputTokens * p.input + outputTokens * p.output + cacheReadTokens * p.cacheRead) / 1_000_000) * 100;
}

// ---------- Anthropic ----------

export class AnthropicLlm implements LlmClient {
  readonly provider = "anthropic" as const;
  private clientPromise: Promise<any>;
  constructor(apiKey?: string) {
    this.clientPromise = import("@anthropic-ai/sdk").then((m) => new m.default(apiKey ? { apiKey } : {}));
  }

  private system(req: { system: string; cacheSystem?: boolean }) {
    return req.cacheSystem
      ? [{ type: "text" as const, text: req.system, cache_control: { type: "ephemeral" as const } }]
      : req.system;
  }

  private usage(model: string, u: any): LlmUsage {
    const inputTokens = u?.input_tokens ?? 0;
    const outputTokens = u?.output_tokens ?? 0;
    const cacheReadTokens = u?.cache_read_input_tokens ?? 0;
    return { inputTokens, outputTokens, cacheReadTokens, model, costCents: priceCents(model, inputTokens, outputTokens, cacheReadTokens) };
  }

  async json<T>(req: LlmJsonRequest<T>) {
    const client = await this.clientPromise;
    const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
    const model = MODELS[req.tier];
    const call = (maxTokens: number) => client.messages.parse({
      model,
      max_tokens: maxTokens,
      system: this.system(req),
      output_config: { format: zodOutputFormat(req.schema as any), effort: req.tier === "fast" ? "low" : "medium" },
      messages: [{ role: "user", content: userContent(req) }],
    });
    const first = req.maxTokens ?? 8000;
    // Thinking shares the max_tokens budget, so a tight cap can cut the JSON off: retry once with 4x room.
    let res = await call(first);
    if (res.stop_reason === "max_tokens") res = await call(Math.min(first * 4, 32_000));
    if (res.stop_reason === "refusal") throw new LlmError(`refusal in ${req.task}`);
    if (res.stop_reason === "max_tokens") throw new LlmError(`output cut off in ${req.task}`);
    const data = res.parsed_output ?? req.schema.parse(JSON.parse(textOf(res.content)));
    return { data: data as T, usage: this.usage(model, res.usage) };
  }

  async text(req: LlmTextRequest) {
    const client = await this.clientPromise;
    const model = MODELS[req.tier];
    const stream = client.messages.stream({
      model,
      max_tokens: req.maxTokens ?? 8000,
      system: this.system(req),
      output_config: { effort: req.tier === "fast" ? "low" : "medium" },
      messages: [{ role: "user", content: userContent(req) }],
    });
    const res = await stream.finalMessage();
    if (res.stop_reason === "refusal") throw new LlmError(`refusal in ${req.task}`);
    return { text: textOf(res.content), usage: this.usage(model, res.usage) };
  }
}

function userContent(req: { prompt: string; documents?: Array<{ mime: string; data: string }> }) {
  if (!req.documents?.length) return req.prompt;
  return [
    ...req.documents.map((d) => ({ type: "document" as const, source: { type: "base64" as const, media_type: d.mime, data: d.data } })),
    { type: "text" as const, text: req.prompt },
  ];
}

function textOf(content: Array<{ type: string; text?: string }>): string {
  return content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
}

export class LlmError extends Error {}

// ---------- Fake (tests, local dev without a key) ----------

export type FakeHandler = (req: LlmJsonRequest<any> | LlmTextRequest) => unknown | Promise<unknown>;

const fakeHandlers = new Map<string, FakeHandler>();

/** Register a deterministic offline implementation for a task. Packages register their own. */
export function registerFakeHandler(task: string, handler: FakeHandler) {
  fakeHandlers.set(task, handler);
}

export class FakeLlm implements LlmClient {
  readonly provider = "fake" as const;
  readonly calls: Array<{ task: string; input?: unknown }> = [];
  constructor(private overrides: Record<string, FakeHandler> = {}) {}

  private handler(task: string): FakeHandler {
    const h = this.overrides[task] ?? fakeHandlers.get(task);
    if (!h) throw new LlmError(`FakeLlm has no handler for task "${task}"`);
    return h;
  }

  async json<T>(req: LlmJsonRequest<T>) {
    this.calls.push({ task: req.task, input: req.input });
    const out = await this.handler(req.task)(req);
    const data = req.schema.parse(out);
    return { data, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costCents: 0, model: "fake" } };
  }

  async text(req: LlmTextRequest) {
    this.calls.push({ task: req.task, input: req.input });
    const out = await this.handler(req.task)(req);
    return { text: String(out), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costCents: 0, model: "fake" } };
  }
}

let singleton: LlmClient | null = null;

/** Anthropic when a key is set (and not forced fake), otherwise the offline fake. */
export function getLlm(): LlmClient {
  if (singleton) return singleton;
  const forced = process.env.PLUG_LLM_PROVIDER;
  const useFake = forced === "fake" || (forced !== "anthropic" && !process.env.ANTHROPIC_API_KEY);
  singleton = useFake ? new FakeLlm() : new AnthropicLlm(process.env.ANTHROPIC_API_KEY);
  return singleton;
}

export function setLlm(client: LlmClient | null) {
  singleton = client;
}

/** Tracks spend across a run and enforces the hard stop from LIMITS. */
export class CostMeter {
  spentCents = 0;
  constructor(private hardStopCents: number) {}
  add(u: LlmUsage) {
    this.spentCents += u.costCents;
    if (this.spentCents > this.hardStopCents) throw new LlmError(`run cost cap hit (${this.spentCents.toFixed(1)}c)`);
  }
}
