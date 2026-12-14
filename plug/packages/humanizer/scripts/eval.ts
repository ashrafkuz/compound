// Humanizer eval (docs/04 §7): 40 common questions x 5 synthetic students.
// Pass bar: 0 hard flags, 0 unsupported claims, soft flags <= 1 per answer on average.
// Usage: npx tsx packages/humanizer/scripts/eval.ts   (fake LLM unless PLUG_LLM_PROVIDER=anthropic)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CostMeter, getLlm, type LlmClient } from "@plug/core";
import { draftAnswers } from "../src/index";
import type { HistoryItem } from "../src/evidence";
import { evalPrograms, evalStudents } from "./eval-fixtures";

const here = dirname(fileURLToPath(import.meta.url));
export const QUESTIONS_PATH = resolve(here, "../eval/questions.json");
export const RESULTS_PATH = resolve(here, "../eval/results.json");

export interface EvalQuestion {
  id: string;
  label: string;
  maxLength?: number;
}

export interface EvalSummary {
  provider: string;
  students: number;
  questions: number;
  answers: number;
  drafted: number;
  queued: number;
  hardFlags: number;
  unsupportedClaims: number;
  avgSoftFlags: number;
  avgVoiceMatch: number;
  avgLatencyMs: number;
  totalCostCents: number;
  costPerAnswerCents: number;
  softByRule: Record<string, number>;
  hardByRule: Record<string, number>;
  queueReasons: Record<string, number>;
  pass: boolean;
}

export interface EvalRow {
  student: string;
  program: string;
  questionId: string;
  questionType: string;
  answer: string;
  hard: string[];
  soft: string[];
  unsupported: string[];
  voiceMatch: number;
  queueReason: string | null;
  latencyMs: number;
}

export async function runEval(opts: { llm?: LlmClient; questions?: EvalQuestion[]; write?: boolean } = {}): Promise<{ summary: EvalSummary; rows: EvalRow[] }> {
  const llm = opts.llm ?? getLlm();
  const questions: EvalQuestion[] = opts.questions ?? JSON.parse(readFileSync(QUESTIONS_PATH, "utf8"));
  const programs = evalPrograms();
  const rows: EvalRow[] = [];
  let cost = 0;
  for (const { id, ctx } of evalStudents()) {
    const history: HistoryItem[] = [];
    // spread the 40 questions over the 5 programs, 8 per application
    for (let p = 0; p < programs.length; p++) {
      const { program, firmPage } = programs[p]!;
      const qs = questions.filter((_, i) => i % programs.length === p);
      if (!qs.length) continue;
      const meter = new CostMeter(Number.POSITIVE_INFINITY);
      const t0 = performance.now();
      const res = await draftAnswers({
        ctx, program, firmPage, llm, meter, bank: [], history: history.slice(-10),
        questions: qs.map((q) => ({ fieldId: q.id, label: q.label.replaceAll("{firm}", program.firmName).replaceAll("{program}", program.title), maxLength: q.maxLength })),
      });
      const per = (performance.now() - t0) / res.length;
      cost += meter.spentCents;
      for (const r of res) {
        rows.push({
          student: id, program: program.firmName, questionId: r.fieldId, questionType: r.questionType, answer: r.answer,
          hard: r.lint.hard.map((f) => f.rule), soft: r.lint.soft.map((f) => f.rule), unsupported: r.factCheck.unsupported,
          voiceMatch: r.voiceMatch, queueReason: r.queueReason ?? null, latencyMs: Math.round(per),
        });
        if (r.answer && r.questionType !== "short_factual") history.push({ questionType: r.questionType, answer: r.answer, evidenceSources: r.evidence.map((e) => e.source) });
      }
    }
  }
  const drafted = rows.filter((r) => r.answer && r.questionType !== "short_factual");
  const count = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000 : 0);
  const hardFlags = rows.reduce((a, r) => a + r.hard.length, 0);
  const unsupportedClaims = rows.reduce((a, r) => a + r.unsupported.length, 0);
  const avgSoftFlags = avg(drafted.map((r) => r.soft.length));
  const summary: EvalSummary = {
    provider: llm.provider,
    students: new Set(rows.map((r) => r.student)).size,
    questions: questions.length,
    answers: rows.length,
    drafted: drafted.length,
    queued: rows.filter((r) => r.queueReason).length,
    hardFlags,
    unsupportedClaims,
    avgSoftFlags,
    avgVoiceMatch: avg(drafted.map((r) => r.voiceMatch)),
    avgLatencyMs: avg(rows.map((r) => r.latencyMs)),
    totalCostCents: Math.round(cost * 1000) / 1000,
    costPerAnswerCents: Math.round((cost / Math.max(1, rows.length)) * 10000) / 10000,
    softByRule: count(rows.flatMap((r) => r.soft)),
    hardByRule: count(rows.flatMap((r) => r.hard)),
    queueReasons: count(rows.filter((r) => r.queueReason).map((r) => r.queueReason!.replace(/".*"|\(.*\)|\d+(?:\.\d+)?/g, "…"))),
    pass: hardFlags === 0 && unsupportedClaims === 0 && avgSoftFlags <= 1,
  };
  if (opts.write) writeFileSync(RESULTS_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), summary, rows }, null, 2) + "\n");
  return { summary, rows };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { summary } = await runEval({ write: true });
  console.log(JSON.stringify(summary, null, 2));
  console.log(`\nwrote ${RESULTS_PATH}`);
  process.exit(summary.pass ? 0 : 1);
}
