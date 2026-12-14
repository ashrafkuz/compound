import type { AtsType, EligibilityGroup, Industry, ProgramType, WorkAuthRule } from "@plug/core";

/** One posting as it comes off a public listing API, before classification. */
export interface RawPosting {
  externalId: string;
  firmName: string;
  title: string;
  url: string;
  locations: string[];
  description?: string;
  postedAt?: string;
  ats: AtsType;
  requisitionId?: string;
  department?: string;
  comp?: string | null;
}

/** A program record ready to upsert: Program fields minus id/firmId/status, plus firmName, programKey, confidence. */
export interface ProgramDraft {
  firmName: string;
  programKey: string;
  title: string;
  programType: ProgramType;
  track: Industry | null;
  locations: string[];
  classYears: number[];
  gradWindow: { from?: string; to?: string } | null;
  eligibilityGroups: EligibilityGroup[];
  workAuthRule: WorkAuthRule;
  opensAt: string | null;
  closesAt: string | null;
  rolling: boolean;
  applyUrl: string;
  atsType: AtsType;
  requisitionId: string | null;
  comp: string | null;
  description: string | null;
  foundFirst: boolean;
  confidence: number;
  externalId?: string;
  /** How this record was classified: "rules", "llm" or "registry". */
  method?: "rules" | "llm" | "registry" | "extract";
  /** Registry rows carry last cycle's dates for forecasts. */
  lastCycle?: { cycle: string; openedAt: string | null; closedAt: string | null } | null;
  notes?: string | null;
  sourceUrl?: string | null;
}

export interface SourceRunSummary {
  sourceId: string;
  name: string;
  kind: string;
  ok: boolean;
  error?: string;
  fetched: number;
  kept: number;
  new: number;
  changed: number;
  unchanged: number;
  closed: number;
  qa: number;
  ms: number;
}

export interface RefreshSummary {
  startedAt: string;
  finishedAt: string;
  sources: number;
  ok: number;
  errors: number;
  errorRate: number;
  new: number;
  changed: number;
  unchanged: number;
  closed: number;
  qa: number;
  communityNew: number;
  foundFirst: number;
  perSource: SourceRunSummary[];
}
