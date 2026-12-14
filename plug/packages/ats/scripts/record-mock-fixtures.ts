// Re-record the mock ATS apply pages into test/fixtures (run: npx tsx packages/ats/scripts/record-mock-fixtures.ts).
// The saved HTML is what the fixture tests load with page.setContent, next to the hand-written real-markup fixtures.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startMockAts } from "../../../apps/mock-ats/src/index";

const PAGES: Array<[string, string]> = [
  ["mock-greenhouse-1000.html", "/greenhouse/example-capital/jobs/1000"],
  ["mock-lever-1004.html", "/lever/northgate-partners/1004"],
  ["mock-ashby-1006.html", "/ashby/bluefin-advisory/1006"],
  ["mock-greenhouse-captcha-1027.html", "/greenhouse/saltmarsh-asset-management/jobs/1027"],
  ["mock-lever-captcha-1057.html", "/lever/oakline-scholars-foundation/1057"],
  ["mock-ashby-captcha-1017.html", "/ashby/meridian-strategy-group/1017"],
  ["mock-greenhouse-account-1038.html", "/greenhouse/brightwater-analytics/jobs/1038"],
  ["mock-lever-assessment-1049.html", "/lever/kestrel-data/1049"],
  ["mock-ashby-ai-question-1033.html", "/ashby/quarry-hill-bank/1033"],
];

const dir = fileURLToPath(new URL("../test/fixtures/", import.meta.url));
const mock = await startMockAts(0);
try {
  for (const [file, path] of PAGES) {
    const res = await fetch(`${mock.url}${path}`);
    const html = (await res.text()).replace(/<meta name="generator" content="plug-mock-ats">/, `<meta name="generator" content="plug-mock-ats"><!-- recorded from mock-ats ${path} -->`);
    writeFileSync(`${dir}${file}`, html);
    console.log(`${res.status} ${path} -> ${file}`);
  }
} finally {
  await mock.close();
}
