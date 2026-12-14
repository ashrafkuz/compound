// ATS detection from the apply URL (and optionally the page HTML).
import type { AtsType } from "@plug/core";
import { allowedSubmitHosts } from "./guard";

const HOSTS: Array<[RegExp, AtsType]> = [
  [/(^|\.)greenhouse\.io$/i, "greenhouse"],
  [/(^|\.)lever\.co$/i, "lever"],
  [/(^|\.)ashbyhq\.com$/i, "ashby"],
  [/(^|\.)smartrecruiters\.com$/i, "smartrecruiters"],
  [/(^|\.)myworkdayjobs\.com$|(^|\.)myworkdaysite\.com$|(^|\.)workday\.com$/i, "workday"],
  [/(^|\.)icims\.com$/i, "icims"],
  [/(^|\.)taleo\.net$/i, "taleo"],
  [/(^|\.)successfactors\.(com|eu)$|^jobs\.sap\.com$/i, "successfactors"],
];

const HTML_HINTS: Array<[RegExp, AtsType]> = [
  [/boards\.greenhouse\.io|job-boards\.greenhouse\.io|grnhse_app|greenhouse\.io\/embed/i, "greenhouse"],
  [/jobs\.lever\.co|lever-jobs-embed|cards\[[0-9a-f-]{36}\]\[field\d+\]/i, "lever"],
  [/jobs\.ashbyhq\.com|ashby_embed|_systemfield_|ashby-application-form/i, "ashby"],
  [/myworkdayjobs\.com|data-automation-id="jobPostingHeader"/i, "workday"],
  [/smartrecruiters\.com/i, "smartrecruiters"],
  [/icims\.com/i, "icims"],
  [/taleo\.net/i, "taleo"],
  [/successfactors/i, "successfactors"],
];

export function detectAts(url: string, html?: string): AtsType {
  let u: URL | null = null;
  try { u = new URL(url); } catch { /* fall through to html */ }
  if (u) {
    const host = u.hostname.toLowerCase();
    for (const [re, ats] of HOSTS) if (re.test(host)) return ats;
    // Mock ATS: /greenhouse/..., /lever/..., /ashby/... on the mock host or localhost.
    if (allowedSubmitHosts().includes(host)) {
      const m = u.pathname.match(/^\/(greenhouse|lever|ashby)\//);
      if (m) return m[1] as AtsType;
    }
    // Embedded boards on employer sites: ?gh_jid=123 is Greenhouse's embed parameter.
    if (u.searchParams.has("gh_jid")) return "greenhouse";
    if (u.searchParams.has("ashby_jid")) return "ashby";
  }
  if (html) {
    const mock = html.match(/<meta name="plug-mock-ats" content="(greenhouse|lever|ashby)"/i);
    if (mock) return mock[1] as AtsType;
    for (const [re, ats] of HTML_HINTS) if (re.test(html)) return ats;
  }
  return "other";
}
