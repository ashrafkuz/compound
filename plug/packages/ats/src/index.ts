// @plug/ats: browser sessions, ATS detection, adapters (Greenhouse, Lever, Ashby), fill plans and the submit guard.
import "./fake";
import type { AtsType } from "@plug/core";
import type { AtsAdapter } from "./adapters/base";
import { greenhouse } from "./adapters/greenhouse";
import { lever } from "./adapters/lever";
import { ashby } from "./adapters/ashby";

export { openBrowserSession, browserbaseConfigured, type BrowserSession, type OpenBrowserSessionOptions } from "./browser";
export { detectAts } from "./detect";
export { buildFillPlan, matchOption, declineOption } from "./fillPlan";
export { assertSubmitAllowed, isSubmitAllowed, allowedSubmitHosts, SubmitNotAllowedError } from "./guard";
export { detectBlockers } from "./blockers";
export { mapUnknownFields, mapFieldsSchema, MAP_FIELDS_TASK, PROFILE_KEYS, isConfident } from "./formReader";
export { mapByRules, isAiUsageQuestion } from "./labels";
export { createAdapter, CONFIRMATION_TEXT, type AtsAdapter, type AdapterConfig } from "./adapters/base";
export { greenhouse, lever, ashby };

const ADAPTERS: Partial<Record<AtsType, AtsAdapter>> = { greenhouse, lever, ashby };

export function getAdapter(ats: AtsType): AtsAdapter | null {
  return ADAPTERS[ats] ?? null;
}
