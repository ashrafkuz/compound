// Shapes and timing for milestone 3: checking the Google Doc the student has open.
// The extension never reads page text. It knows only the doc ID from the tab URL;
// the server fetches the doc through Drive with the student's own Google account.

/** A doc must be the focused tab this long before its first check. */
export const FIRST_CHECK_AFTER_MS = 2 * 60 * 1000;
/** Then at most this often while it stays focused. */
export const RECHECK_EVERY_MS = 5 * 60 * 1000;
/** Results kept locally, newest first. */
export const MAX_DOC_RESULTS = 30;

export interface ActiveDoc {
  docId: string;
  tabId: number;
  /** When this doc became the focused tab in a focused window. */
  since: number;
}

/** Whether the focused doc should be checked now. */
export function dueForCheck(now: number, active: ActiveDoc | null, lastCheckedAt: number | undefined): boolean {
  if (!active) return false;
  if (now - active.since < FIRST_CHECK_AFTER_MS) return false;
  return lastCheckedAt === undefined || now - lastCheckedAt >= RECHECK_EVERY_MS;
}

/** What the server found for one doc. Shown in the side panel. */
export interface MatchView {
  id: string;
  fileName: string;
  fileId: string;
  link: string;
  location: string | null;
  why: string;
  whatTransfers: string;
  whatMustChange: string;
  evidenceExcerpt: string;
  confidence: number;
  status: 'new' | 'shown' | 'not_useful' | 'dismissed' | 'opened';
  createdAt: string;
}

export type CheckResponse =
  // notify: the server's milestone 6 rules allow a card for this match now.
  | { status: 'match'; match: MatchView; notify?: boolean }
  | { status: 'paused' }
  | { status: 'nothing'; reason: string }
  | { status: 'too_little'; added: number }
  | { status: 'budget'; reason: string }
  | { status: 'not_readable' }
  // Phase 2: the doc is a brief (milestone 11); offer: show the "start a project" card now.
  | { status: 'brief'; brief: { offer: boolean; title: string | null } }
  // Phase 2: the doc is linked to a project and the student already chose past work for this part.
  | { status: 'approved'; recommendationId: string; project: { projectId: string; requirementId: string | null } };

export interface DocResult {
  checkedAt: number;
  status: CheckResponse['status'] | 'error';
  /** Plain-language note. Never document text. */
  message?: string;
}

export type DocResults = Record<string, DocResult>;

/** Adds a result and keeps only the newest MAX_DOC_RESULTS docs. */
export function withResult(results: DocResults, docId: string, result: DocResult): DocResults {
  const next = { ...results, [docId]: result };
  const keep = Object.entries(next)
    .sort((a, b) => b[1].checkedAt - a[1].checkedAt)
    .slice(0, MAX_DOC_RESULTS);
  return Object.fromEntries(keep);
}

/** One line for the side panel about the latest check of this doc. */
export function resultLine(result: DocResult | undefined, paused: boolean): string {
  if (paused) return 'Compound is paused. Nothing is being read.';
  if (!result) return 'Compound checks a doc after you have had it open for two minutes.';
  switch (result.status) {
    case 'paused':
      return 'Compound is paused. Nothing is being read.';
    case 'not_readable':
      return "None of your linked Google accounts can open this doc. Add the account that owns it from the popup.";
    case 'budget':
      return result.message ?? 'The check limit is reached. Compound will try again later.';
    case 'error':
      return result.message ?? 'The last check did not finish. Compound will try again.';
    default:
      return 'Nothing useful for this doc yet. Compound will stay quiet until it finds something.';
  }
}
