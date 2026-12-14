// Manual smoke run against a local mock ATS (never a real ATS): npx tsx packages/ats/scripts/smoke.ts
import { fileURLToPath } from "node:url";
import { makeStudent } from "@plug/core";
import { startMockAts } from "../../../apps/mock-ats/src/index";
import { buildFillPlan, getAdapter, openBrowserSession } from "../src/index";

const resume = fileURLToPath(new URL("../test/fixtures/Maya_Testwell_Resume.pdf", import.meta.url));
const mock = await startMockAts(0);
const s = await openBrowserSession({ provider: "local" });
try {
  for (const [ats, p] of [["greenhouse", "/greenhouse/example-capital/jobs/1000"], ["lever", "/lever/northgate-partners/1004"], ["ashby", "/ashby/bluefin-advisory/1006"]] as const) {
    const a = getAdapter(ats)!;
    await a.open(s, mock.url + p);
    const form = await a.readForm(s);
    const answers = form.fields.filter((f) => f.profileKey === "custom" || f.profileKey === "how_heard").map((f) => ({ fieldId: f.id, answer: f.profileKey === "how_heard" ? "Career fair" : "Synthetic answer for a smoke run." }));
    const { plan, missingRequired } = buildFillPlan(form, makeStudent(), answers, resume);
    const fill = await a.fill(s, plan);
    const sub = await a.submit(s);
    console.log(ats, { fields: form.fields.length, missingRequired, fillErrors: fill.errors, submit: sub, confirmation: (await a.readConfirmation(s))?.text.slice(0, 60) });
  }
} finally {
  await s.close();
  await mock.close();
}
