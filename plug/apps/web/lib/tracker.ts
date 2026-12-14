import type { ApplicationStatus } from "@plug/core";

export const TRACKER_COLUMNS = ["Found", "Drafted", "Needs you", "Submitted", "Assessment", "Interview", "Offer", "Closed"] as const;
export type TrackerColumn = (typeof TRACKER_COLUMNS)[number];

export function columnFor(status: ApplicationStatus | string): TrackerColumn {
  switch (status) {
    case "found": return "Found";
    case "drafted":
    case "queued": return "Drafted";
    case "needs_you": return "Needs you";
    case "submitting":
    case "submitted": return "Submitted";
    case "assessment": return "Assessment";
    case "interview": return "Interview";
    case "offer": return "Offer";
    default: return "Closed";
  }
}

export const STATUS_LABEL: Record<string, string> = {
  found: "Found", drafted: "Drafted", queued: "Waiting on you", needs_you: "Needs you", submitting: "Sending", submitted: "Submitted",
  assessment: "Assessment", interview: "Interview", offer: "Offer", rejected: "Rejected", closed: "Closed", skipped: "Skipped", failed: "Didn't go through",
};

export const PROGRAM_TYPE_LABEL: Record<string, string> = {
  early_insight: "Early insight", diversity: "Diversity program", sophomore_internship: "Sophomore internship", summer_internship: "Summer internship",
  fellowship: "Fellowship", case_competition: "Case competition", scholarship: "Scholarship", research: "Research",
};

export const INDUSTRY_LABEL: Record<string, string> = {
  finance_ib: "Investment banking", finance_st: "Sales and trading", finance_am: "Asset management", finance_pe_vc: "PE and VC",
  consulting: "Consulting", tech_swe: "Software engineering", tech_pm: "Product management", tech_data: "Data", other: "Other",
};
