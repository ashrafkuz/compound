/**
 * Model IDs live here and nowhere else. Checked against Anthropic's model list on 2026-12-14.
 * Fast: extraction, classification, matching. Strong: drafting and the humanizer.
 */
export const MODELS = {
  fast: process.env.PLUG_MODEL_FAST ?? "claude-haiku-5-5",
  strong: process.env.PLUG_MODEL_STRONG ?? "claude-sonnet-5-5",
} as const;

export type ModelTier = keyof typeof MODELS;

/** USD per million tokens (input, output, cache read). Used by the cost dashboard and run cost caps. */
export const MODEL_PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
};
