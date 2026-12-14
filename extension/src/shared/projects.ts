// Phase 2 shapes as the server returns them (supabase/functions/_shared/projectRoutes.ts), and pure
// helpers for the projects page and the side panel. Tested directly.

export type Classification = 'reuse' | 'adapt' | 'new';
export type Approval = 'pending' | 'accepted' | 'rejected';
export type CheckResult = 'yes' | 'unsure' | 'no';
export type Stage = 'understanding' | 'requirements' | 'searching' | 'evaluating' | 'preparing' | 'done';
export type TransferStatus = 'transfers_directly' | 'new_input_needed' | 'better_evidence_available' | 'verify_assumptions' | 'does_not_transfer';

export const CHECK_NAMES = ['addresses_requirement', 'comparable_context', 'method_transfers', 'evidence_valid', 'reuse_allowed', 'net_effort_saved'] as const;
export type CheckName = (typeof CHECK_NAMES)[number];

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Requirement {
  id: string;
  projectId: string;
  position: number;
  title: string;
  detail: string;
  origin: 'explicit' | 'inferred' | 'student';
  quote: string | null;
}

export interface Recommendation {
  id: string;
  projectId: string;
  requirementId: string;
  documentId: string | null;
  chunkId: string | null;
  classification: Classification;
  checkFirst: boolean;
  title: string;
  explanation: string;
  whatDone: string | null;
  transferable: string[];
  doesNotTransfer: string[];
  adaptations: string[];
  remainingActions: ChecklistItem[];
  limitations: string | null;
  evidenceExcerpt: string | null;
  location: string | null;
  checks: Record<CheckName, { result: CheckResult; note: string }> | null;
  transferMap: { past: string; current: string; status: TransferStatus }[];
  permissionStatus: 'ok' | 'check' | 'restricted';
  permissionNote: string | null;
  learningRisk: 'low' | 'medium' | 'high';
  freshnessStatus: 'current' | 'dated' | 'unknown';
  freshnessNote: string | null;
  confidence: number;
  effort: { baseline: number; retrieval: number; adaptation: number; verification: number; net: number };
  reviewRequired: boolean;
  approvalStatus: Approval;
  createdAt: string;
  decidedAt: string | null;
  source: { fileName: string; fileId: string; link: string; location: string | null; modifiedAt: string | null } | null;
}

export interface Totals {
  requirements: number;
  analyzed: number;
  reuse: number;
  adapt: number;
  newWork: number;
  withPastWork: number;
  accepted: number;
  pending: number;
  rejected: number;
  checkFirst: number;
  effortAvoidedMinutes: number;
}

export interface BriefDetails {
  deliverables: string[];
  dependencies: string[];
  evaluationCriteria: string[];
  learningObjectives: string[];
  constraints: string[];
  deadlines: string[];
  evidenceNeeded: string[];
}

export interface Project {
  id: string;
  title: string;
  summary: string;
  objective: string;
  projectType: string | null;
  course: string | null;
  deadline: string | null;
  reuseRules: string | null;
  briefKind: 'doc' | 'upload' | 'paste' | 'description';
  briefDocId: string | null;
  briefName: string | null;
  briefLink: string | null;
  briefWords: number;
  details: BriefDetails;
  status: 'draft' | 'analyzing' | 'ready';
  analysis: { stage: Stage; done: number; total: number };
  insight: { kind: 'shared_asset'; text: string; fileName: string; requirementIds: string[] } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectView {
  project: Project;
  requirements: Requirement[];
  recommendations: Recommendation[];
  totals: Totals;
  docs: { docId: string; title: string | null; currentRequirementId: string | null }[];
}

export interface ProjectSummary {
  id: string;
  title: string;
  summary: string;
  deadline: string | null;
  status: Project['status'];
  briefKind: Project['briefKind'];
  createdAt: string;
  totals: Totals;
}

export interface DocProject extends Partial<ProjectView> {
  link: { docId: string; projectId: string; currentRequirementId: string | null } | null;
  brief?: { isBrief: boolean; title: string | null; status: string } | null;
}

// ---------------------------------------------------------------------------------------------
// Words

/** The five steps, lowercase (milestone 13). */
export const STEPS: { stage: Exclude<Stage, 'done'>; label: string }[] = [
  { stage: 'understanding', label: 'understanding your project' },
  { stage: 'requirements', label: 'identifying requirements' },
  { stage: 'searching', label: 'searching your previous work' },
  { stage: 'evaluating', label: 'evaluating matches' },
  { stage: 'preparing', label: 'preparing your starting point' },
];

export type StepState = 'done' | 'active' | 'waiting' | 'yours';

/** The state of each step, given the stage being worked on now (or 'done'). */
export function stepStates(current: Stage, paused = false): StepState[] {
  const i = current === 'done' ? STEPS.length : STEPS.findIndex((s) => s.stage === current);
  // paused: nothing runs; the step at `current` waits on the student (e.g. checking the requirements).
  return STEPS.map((_, k) => (k < i ? 'done' : k === i ? (paused ? 'yours' : 'active') : 'waiting'));
}

export const CLASS_LABEL: Record<Classification, string> = { reuse: 'reuse', adapt: 'adapt', new: 'new work' };
export const APPROVAL_LABEL: Record<Approval, string> = { pending: 'not reviewed', accepted: 'using this', rejected: 'not a fit' };
export const ORIGIN_LABEL: Record<Requirement['origin'], string> = { explicit: 'stated in the brief', inferred: 'inferred', student: 'added by you' };
export const CHECK_LABEL: Record<CheckName, string> = {
  addresses_requirement: 'addresses the requirement',
  comparable_context: 'comparable context',
  method_transfers: 'method transfers',
  evidence_valid: 'evidence still valid',
  reuse_allowed: 'reuse rules allow it',
  net_effort_saved: 'saves effort overall',
};
export const CHECK_RESULT_LABEL: Record<CheckResult, string> = { yes: 'yes', unsure: 'check', no: 'no' };
export const TRANSFER_LABEL: Record<TransferStatus, string> = {
  transfers_directly: 'transfers directly',
  new_input_needed: 'new input needed',
  better_evidence_available: 'better evidence available',
  verify_assumptions: 'verify assumptions',
  does_not_transfer: 'does not transfer',
};

/** "3 of your 5 requirements already have past work" (milestone 15). */
export function headline(t: Totals): string {
  if (!t.requirements) return 'add the requirements of your project to begin.';
  if (t.analyzed < t.requirements && t.analyzed === 0) return `${t.requirements} ${t.requirements === 1 ? 'requirement' : 'requirements'}, not analysed yet.`;
  if (!t.withPastWork) return `none of your ${t.requirements} requirements has past work yet. this one starts fresh.`;
  return `${t.withPastWork} of your ${t.requirements} ${t.requirements === 1 ? 'requirement' : 'requirements'} already ${t.withPastWork === 1 ? 'has' : 'have'} past work`;
}

/** "about 3 h 20 min" — always an estimate. */
export function formatMinutes(m: number): string {
  const n = Math.max(0, Math.round(m));
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const r = n % 60;
  const rounded = r < 8 ? 0 : r < 23 ? 15 : r < 38 ? 30 : r < 53 ? 45 : 60;
  const hours = rounded === 60 ? h + 1 : h;
  const mins = rounded === 60 ? 0 : rounded;
  return mins ? `${hours} h ${mins} min` : `${hours} h`;
}

/** The bar's three segments as shares of the analysed requirements (counts, not progress). */
export function barSegments(t: Totals): { key: Classification; count: number; share: number }[] {
  const total = t.reuse + t.adapt + t.newWork;
  return (
    [
      { key: 'reuse' as const, count: t.reuse },
      { key: 'adapt' as const, count: t.adapt },
      { key: 'new' as const, count: t.newWork },
    ]
  ).map((s) => ({ ...s, share: total ? s.count / total : 0 }));
}

/** The class a requirement shows: a rejected Reuse or Adapt is New work (as the server counts it). */
export function shownClass(r: Pick<Recommendation, 'classification' | 'approvalStatus'> | undefined): Classification | null {
  if (!r) return null;
  return r.approvalStatus === 'rejected' ? 'new' : r.classification;
}

export function recFor(view: Pick<ProjectView, 'recommendations'>, requirementId: string): Recommendation | undefined {
  return view.recommendations.find((r) => r.requirementId === requirementId);
}

/** Requirements still to classify after an interrupted analysis. */
export function unanalysed(view: Pick<ProjectView, 'requirements' | 'recommendations'>): string[] {
  const done = new Set(view.recommendations.map((r) => r.requirementId));
  return view.requirements.filter((r) => !done.has(r.id)).map((r) => r.id);
}

// ---------------------------------------------------------------------------------------------
// Routes of projects.html (hash routes, so the page works from the extension package)

export type Route =
  | { name: 'list' }
  | { name: 'new'; docId: string | null }
  | { name: 'project'; id: string; requirementId: string | null }
  | { name: 'compare'; id: string; recommendationId: string };

const ID = /^[0-9a-f-]{36}$/i;
const DOC = /^[\w-]{10,}$/;

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '') || '/projects';
  const [path, query = ''] = raw.split('?');
  const seg = (path ?? '').split('/').filter(Boolean);
  if (seg[0] !== 'projects') return { name: 'list' };
  if (seg.length === 1) return { name: 'list' };
  if (seg[1] === 'new') {
    const doc = new URLSearchParams(query).get('doc');
    return { name: 'new', docId: doc && DOC.test(doc) ? doc : null };
  }
  const id = seg[1]!;
  if (!ID.test(id)) return { name: 'list' };
  if (seg[2] === 'compare' && seg[3] && ID.test(seg[3])) return { name: 'compare', id, recommendationId: seg[3] };
  if (seg[2] === 'r' && seg[3] && ID.test(seg[3])) return { name: 'project', id, requirementId: seg[3] };
  return { name: 'project', id, requirementId: null };
}

export function routeHash(r: Route): string {
  switch (r.name) {
    case 'list':
      return '#/projects';
    case 'new':
      return r.docId ? `#/projects/new?doc=${encodeURIComponent(r.docId)}` : '#/projects/new';
    case 'project':
      return r.requirementId ? `#/projects/${r.id}/r/${r.requirementId}` : `#/projects/${r.id}`;
    case 'compare':
      return `#/projects/${r.id}/compare/${r.recommendationId}`;
  }
}

/** A Google Docs URL's file ID, or null. */
export function docIdFromLink(url: string): string | null {
  const m = /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{10,})/.exec(url.trim());
  return m ? m[1]! : null;
}

/** Only Google Docs / Drive links from the server are opened. */
export function isSafeLink(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'docs.google.com' || u.hostname === 'drive.google.com');
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// The analysis driver (milestone 13): each step is one server request, so the progress is real.

export type Call = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;
export interface Progress {
  stage: Stage;
  done: number;
  total: number;
}

/** Steps 3 to 5. Classifies only what is still unanalysed when resuming. */
/** How many requirements are classified at once. */
export const CLASSIFY_CONCURRENCY = 4;

export async function runAnalysis(call: Call, id: string, onProgress: (p: Progress) => void, opts: { resume?: string[] } = {}): Promise<ProjectView> {
  let ids = opts.resume;
  if (!ids) {
    onProgress({ stage: 'searching', done: 0, total: 0 });
    const started = await call<ProjectView & { toClassify: string[] }>(`/projects/${id}/analyze`, { method: 'POST' });
    ids = started.toClassify;
  }
  const total = ids.length;
  // A few requirements at a time: each is a separate model call on the server, so this is several
  // times faster than one by one without flooding the daily limit or the server. After the first
  // failure no new request starts; requests already running finish, and their work is kept.
  let next = 0;
  let done = 0;
  let failure: unknown = null;
  onProgress({ stage: 'evaluating', done: 0, total });
  const worker = async () => {
    while (failure === null && next < ids!.length) {
      const rid = ids![next++];
      try {
        await call(`/requirements/${rid}/classify`, { method: 'POST' });
        done++;
        onProgress({ stage: 'evaluating', done, total });
      } catch (e) {
        if (failure === null) failure = e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CLASSIFY_CONCURRENCY, ids.length) }, worker));
  if (failure !== null) throw failure;
  onProgress({ stage: 'preparing', done: total, total });
  const view = await call<ProjectView>(`/projects/${id}/finish`, { method: 'POST' });
  onProgress({ stage: 'done', done: total, total });
  return view;
}

/** Reads a File as base64 for POST /projects. Refuses files over 10 MB before sending them. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown',
};

export function uploadType(name: string, type: string): string | null {
  if (Object.values(UPLOAD_TYPES).includes(type)) return type;
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return UPLOAD_TYPES[ext] ?? null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

// ---------------------------------------------------------------------------------------------
// Build my starting draft

/** A starting draft can be built once at least one Reuse or Adapt suggestion is accepted. */
export const canBuildDraft = (v: ProjectView) =>
  v.recommendations.some((r) => r.approvalStatus === 'accepted' && r.classification !== 'new' && r.source !== null);

export type DraftReply = ProjectView & { draft: { docId: string; link: string; title: string } };

/**
 * Asks the server for the draft. When the account has not granted drive.file yet (draft_access), runs
 * Google's permission window for that account through `grant`, then tries once more.
 */
export async function buildDraft(
  call: (path: string, init: { body: unknown }) => Promise<DraftReply>,
  grant: (account: string) => Promise<void>,
  id: string,
): Promise<DraftReply> {
  const path = `/projects/${encodeURIComponent(id)}/draft`;
  try {
    return await call(path, { body: {} });
  } catch (e) {
    const err = e as { code?: string; account?: string };
    if (err?.code !== 'draft_access' || !err.account) throw e;
    await grant(err.account);
    return call(path, { body: {} });
  }
}
