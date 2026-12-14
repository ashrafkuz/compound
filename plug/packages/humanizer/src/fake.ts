// Deterministic offline handlers for every LLM task the humanizer uses. They read req.input, never the prompt.
import { registerFakeHandler, type LintFlag, type LengthLimit } from "@plug/core";
import { composeAnswer, type DraftInput } from "./compose";
import { enforceLimit, ruleBasedRevise } from "./fixes";
import { splitClaims } from "./factcheck";
import { KNOWN_FIRMS, lint, type LintOptions } from "./lint";
import { parseResumeText, pdfText } from "./resume";

export interface ReviseInput {
  text: string;
  flags: LintFlag[];
  contractions: boolean;
  limit: LengthLimit | null;
  draftInput?: DraftInput | null;
}

export interface AdaptInput {
  answer: string;
  firmName: string;
  programTitle: string;
  limit: LengthLimit | null;
  lintOptions: LintOptions;
}

registerFakeHandler("humanizer.draft", (req) => ({ answer: composeAnswer(req.input as DraftInput) }));

registerFakeHandler("humanizer.revise", (req) => {
  const inp = req.input as ReviseInput;
  // Sameness can't be fixed by swapping words: write the answer from a different template instead.
  if (inp.draftInput && inp.flags.some((f) => f.rule === "sameness")) {
    const d = inp.draftInput;
    for (let k = 1; k <= 6; k++) {
      const alt = composeAnswer({ ...d, variant: d.variant + k * 3 });
      const r = lint(alt, d.lintOptions);
      if (!r.hard.length && !r.soft.length) return { answer: alt };
    }
  }
  return { answer: enforceLimit(ruleBasedRevise(inp.text, inp.flags, { contractions: inp.contractions }), inp.limit ?? undefined) };
});

registerFakeHandler("humanizer.adapt", (req) => {
  const inp = req.input as AdaptInput;
  let text = inp.answer;
  for (const group of KNOWN_FIRMS) {
    for (const alias of [...group].sort((a, b) => b.length - a.length)) {
      if (inp.firmName.toLowerCase().includes(alias.toLowerCase())) continue;
      text = text.replace(new RegExp(`(?<![\\w.])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`, "g"), inp.firmName);
    }
  }
  return { answer: enforceLimit(text, inp.limit ?? undefined) };
});

registerFakeHandler("humanizer.claims", (req) => {
  const { answer } = req.input as { answer: string };
  return { claims: splitClaims(answer).map((claim) => ({ claim })) };
});

registerFakeHandler("resume.parse", async (req) => {
  const inp = (req.input ?? {}) as { text?: string };
  let text = inp.text ?? "";
  const docs = (req as { documents?: Array<{ mime: string; data: string }> }).documents;
  if (!text && docs?.length) text = (await Promise.all(docs.map((d) => pdfText(Buffer.from(d.data, "base64"))))).join("\n");
  return parseResumeText(text);
});
