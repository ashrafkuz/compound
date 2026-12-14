// Phase 2 routes: projects, requirements, recommendations and docs linked to projects.
// Every route takes the caller's Compound session (checked in router.ts) and filters by owner; another
// user's project, requirement or recommendation reads as not found.
//
// The analysis runs as a sequence of short requests driven by the page, so each stays inside Edge
// Function limits and the five steps the student sees are the server's real stages (milestone 13):
//   POST /projects                    understanding your project   (reads the brief)
//   POST /projects/:id/extract        identifying requirements     (Haiku)
//   POST /projects/:id/analyze        searching your previous work (one embedding call)
//   POST /requirements/:id/classify   evaluating matches           (one request per requirement)
//   POST /projects/:id/finish         preparing your starting point
import { MAX_FILE_BYTES, MIME, UnsupportedFileError, extractFromBytes } from './extract.ts';
import { DEFAULT_DAILY_DRAFTS, DRAFT_EVENT, buildSections, canDraft, chooseDraftAccount, draftBudget, draftHtml, draftTitle, needsDraftAccess } from './draft.ts';
import { HttpError, createGoogleDoc } from './google.ts';
import { FILE_ID, UUID, body, json } from './http.ts';
import { readOpenDoc } from './openDoc.ts';
import {
  type AnalysisState,
  type BriefKind,
  type ChecklistItem,
  type Decision,
  type ProjectDeps,
  type ProjectRow,
  type RecommendationView,
  type RequirementInput,
  type RequirementRow,
  BRIEF_CONFIDENCE,
  MAX_BRIEF_STORED_CHARS,
  MAX_REQUIREMENTS_EDITED,
  applyDecision,
  classifyRequirement,
  embedRequirements,
  extractProject,
  findInsight,
  projectBudget,
  projectTotals,
} from './projects.ts';
import { countWords, normalizeText } from './text.ts';
import type { Context } from './router.ts';

const UPLOAD_TYPES = new Set<string>([MIME.pdf, MIME.docx, MIME.text, MIME.markdown, MIME.markdownAlt]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DOC_URL = /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{10,})/;

function deps(ctx: Context): ProjectDeps {
  return { store: ctx.store, embedder: ctx.embedder, chat: ctx.chat, budget: ctx.budget };
}

const bad = (message: string) => new HttpError(400, message, 'bad_request');
const notFound = () => new HttpError(404, 'Not found.', 'not_found');

/** An optional short text field: undefined keeps the current value, null or '' clears it. */
function optText(x: unknown, max: number, name: string): string | null | undefined {
  if (x === undefined) return undefined;
  if (x === null) return null;
  if (typeof x !== 'string') throw bad(`${name} must be text.`);
  const s = x.replace(/\s+/g, ' ').trim();
  if (s.length > max) throw bad(`${name} is too long.`);
  return s || null;
}

function optDate(x: unknown): string | null | undefined {
  if (x === undefined) return undefined;
  if (x === null || x === '') return null;
  if (typeof x !== 'string' || !DATE.test(x) || Number.isNaN(Date.parse(`${x}T00:00:00Z`))) throw bad('deadline must be a date (yyyy-mm-dd).');
  return x;
}

function requirementInput(x: { title?: unknown; detail?: unknown }, partial: boolean): Partial<RequirementInput> {
  const out: Partial<RequirementInput> = {};
  if (x.title !== undefined || !partial) {
    if (typeof x.title !== 'string' || !x.title.trim()) throw bad('a requirement needs a name.');
    if (x.title.length > 120) throw bad('requirement name is too long.');
    out.title = x.title.replace(/\s+/g, ' ').trim();
  }
  if (x.detail !== undefined || !partial) {
    if (x.detail !== undefined && x.detail !== null && typeof x.detail !== 'string') throw bad('requirement detail must be text.');
    const d = typeof x.detail === 'string' ? x.detail.replace(/\s+/g, ' ').trim() : '';
    if (d.length > 600) throw bad('requirement detail is too long.');
    out.detail = d;
  }
  return out;
}

function decodeBase64(data: string): Uint8Array {
  // 10 MB of file is at most about 13.4 MB of base64.
  if (data.length > Math.ceil(MAX_FILE_BYTES / 3) * 4 + 4) throw new HttpError(413, 'that file is over 10 mb.', 'too_large');
  let bin: string;
  try {
    bin = atob(data);
  } catch {
    throw bad('the file could not be read.');
  }
  if (bin.length > MAX_FILE_BYTES) throw new HttpError(413, 'that file is over 10 mb.', 'too_large');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Reads the brief from the request. Uploaded files are turned into text here and never stored. */
async function readBrief(ctx: Context, owner: string, src: Record<string, unknown>): Promise<{ kind: BriefKind; text: string; name: string | null; docId: string | null; pageKey?: string }> {
  switch (src.kind) {
    case 'page': {
      // A page the student had open (a Canvas assignment): its text, kept like an upload. The address is not stored.
      if (typeof src.text !== 'string' || !src.text.trim()) throw bad('compound could not read that page. try pasting the text instead.');
      if (src.text.length > MAX_BRIEF_STORED_CHARS * 4) throw bad('that page is too long. paste the part that describes the project.');
      const name = typeof src.title === 'string' ? src.title.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      const pageKey = typeof src.pageKey === 'string' && /^page_[0-9a-f]{40}$/.test(src.pageKey) ? src.pageKey : undefined;
      return { kind: 'page', text: src.text, name: name || null, docId: null, pageKey };
    }
    case 'doc': {
      let docId = typeof src.docId === 'string' ? src.docId : '';
      if (!docId && typeof src.url === 'string') docId = DOC_URL.exec(src.url.trim())?.[1] ?? '';
      if (!FILE_ID.test(docId)) throw bad('paste the link of a google doc.');
      const doc = await readOpenDoc(ctx, owner, docId, undefined).catch((e) => {
        if (e instanceof HttpError && e.code === 'not_a_doc') throw bad('only google docs can be used as a brief link. upload a pdf or word file instead.');
        throw e;
      });
      if (!doc) throw new HttpError(404, 'none of your linked google accounts can open that doc.', 'not_readable');
      return { kind: 'doc', text: doc.text, name: doc.file.name, docId };
    }
    case 'upload': {
      const name = typeof src.name === 'string' ? src.name.slice(0, 200) : '';
      const mimeType = typeof src.mimeType === 'string' ? src.mimeType : '';
      if (!UPLOAD_TYPES.has(mimeType)) throw bad('upload a pdf, word (.docx) or text file.');
      if (typeof src.data !== 'string' || !src.data) throw bad('the file is empty.');
      try {
        const { text } = await extractFromBytes(mimeType, decodeBase64(src.data));
        return { kind: 'upload', text, name: name || null, docId: null };
      } catch (e) {
        if (e instanceof HttpError) throw e;
        if (e instanceof UnsupportedFileError) throw bad('upload a pdf, word (.docx) or text file.');
        throw new HttpError(400, 'compound could not read text from that file. try pasting the text instead.', 'unreadable_file');
      }
    }
    case 'paste':
    case 'description': {
      if (typeof src.text !== 'string') throw bad('add the text of the brief.');
      const max = src.kind === 'description' ? 4000 : MAX_BRIEF_STORED_CHARS;
      if (src.text.length > max) throw bad('that text is too long.');
      return { kind: src.kind, text: src.text, name: null, docId: null };
    }
    default:
      throw bad('choose how to add the brief.');
  }
}

export interface ProjectView {
  project: Omit<ProjectRow, 'owner' | 'briefText'> & { briefLink: string | null; briefWords: number };
  requirements: Omit<RequirementRow, 'embedding'>[];
  recommendations: Omit<RecommendationView, 'owner'>[];
  totals: ReturnType<typeof projectTotals>;
  docs: { docId: string; title: string | null; currentRequirementId: string | null }[];
}

function stripRec(r: RecommendationView): Omit<RecommendationView, 'owner'> {
  const { owner: _owner, ...rest } = r;
  return rest;
}

export async function projectView(ctx: Context, owner: string, id: string): Promise<ProjectView> {
  const { store } = ctx;
  const project = await store.getProject(owner, id);
  if (!project) throw notFound();
  const [requirements, recommendations, docs] = await Promise.all([store.listRequirements(owner, id), store.listRecommendations(owner, id), store.listDocLinks(owner, id)]);
  const { owner: _o, briefText, ...p } = project;
  return {
    project: { ...p, briefLink: project.briefDocId ? `https://docs.google.com/document/d/${encodeURIComponent(project.briefDocId)}/edit` : null, briefWords: countWords(briefText) },
    requirements: requirements.map(({ embedding: _e, ...r }) => r),
    recommendations: recommendations.map(stripRec),
    totals: projectTotals(requirements, recommendations),
    docs: docs.map((d) => ({ docId: d.docId, title: d.title, currentRequirementId: d.currentRequirementId })),
  };
}

async function ownedProject(ctx: Context, owner: string, id: string): Promise<ProjectRow> {
  if (!UUID.test(id)) throw notFound();
  const p = await ctx.store.getProject(owner, id);
  if (!p) throw notFound();
  return p;
}

async function ownedRequirement(ctx: Context, owner: string, id: string): Promise<RequirementRow> {
  if (!UUID.test(id)) throw notFound();
  const r = await ctx.store.getRequirement(owner, id);
  if (!r) throw notFound();
  return r;
}

async function ownedRecommendation(ctx: Context, owner: string, id: string): Promise<RecommendationView> {
  if (!UUID.test(id)) throw notFound();
  const r = await ctx.store.getRecommendation(owner, id);
  if (!r) throw notFound();
  return r;
}

function parseChecklist(x: unknown): ChecklistItem[] {
  if (!Array.isArray(x) || x.length > 30) throw bad('the checklist must be a list of at most 30 items.');
  const seen = new Set<string>();
  return x.map((it) => {
    const i = it as Record<string, unknown>;
    if (!i || typeof i.id !== 'string' || !/^[\w-]{1,40}$/.test(i.id) || seen.has(i.id)) throw bad('each item needs an id.');
    if (typeof i.text !== 'string' || !i.text.trim() || i.text.length > 300) throw bad('each item needs text, at most 300 characters.');
    seen.add(i.id);
    return { id: i.id, text: i.text.replace(/\s+/g, ' ').trim(), done: i.done === true };
  });
}

const analysis = (stage: AnalysisState['stage'], done = 0, total = 0): AnalysisState => ({ stage, done, total });

/** Returns a response if the path is a Phase 2 route, or null. */
export async function handleProjectRoute(req: Request, ctx: Context, owner: string, path: string): Promise<Response | null> {
  const { store } = ctx;
  const m = req.method;
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);

  // /projects
  if (seg[0] === 'projects' && seg.length === 1) {
    if (m === 'GET') {
      const projects = await store.listProjects(owner);
      const out = await Promise.all(
        projects.map(async (p) => {
          const [reqs, recs] = await Promise.all([store.listRequirements(owner, p.id), store.listRecommendations(owner, p.id)]);
          return { id: p.id, title: p.title, summary: p.summary, deadline: p.deadline, status: p.status, briefKind: p.briefKind, createdAt: p.createdAt, totals: projectTotals(reqs, recs) };
        }),
      );
      return json({ projects: out });
    }
    if (m === 'POST') {
      const input = await body<Record<string, unknown>>(req);
      const src = input.source && typeof input.source === 'object' ? (input.source as Record<string, unknown>) : {};
      const title = optText(input.title, 120, 'title');
      const deadline = optDate(input.deadline);
      const projectType = optText(input.projectType, 60, 'project type');
      const course = optText(input.course, 120, 'course');
      const reuseRules = optText(input.reuseRules, 1000, 'reuse rules');
      const over = await projectBudget(owner, deps(ctx), new Date(), 'create');
      if (over) return json({ status: 'budget', reason: over, error: 'budget', message: over }, 429);

      const brief = await readBrief(ctx, owner, src);
      const text = normalizeText(brief.text).slice(0, MAX_BRIEF_STORED_CHARS);
      if (countWords(text) < 5) throw bad(brief.kind === 'upload' ? 'compound found no text in that file. try pasting the text instead.' : 'add a few more words about the project.');

      const id = await store.createProject({
        owner,
        title: title ?? brief.name?.replace(/\.(pdf|docx|txt|md)$/i, '').replace(/^copy of\s+/i, '') ?? 'new project',
        summary: '',
        objective: '',
        projectType: projectType ?? null,
        course: course ?? null,
        deadline: deadline ?? null,
        reuseRules: reuseRules ?? null,
        briefKind: brief.kind,
        briefDocId: brief.docId,
        briefName: brief.name,
        briefText: text,
        details: { deliverables: [], dependencies: [], evaluationCriteria: [], learningObjectives: [], constraints: [], deadlines: [], evidenceNeeded: [] },
        status: 'draft',
        analysis: analysis('understanding'),
        insight: null,
      });
      if (brief.docId) await store.setBriefStatus(owner, brief.docId, 'accepted');
      if (brief.pageKey) await store.setBriefStatus(owner, brief.pageKey, 'accepted');
      await store.logEvent(owner, 'project_created', { brief: brief.kind, words: countWords(text) });
      return json(await projectView(ctx, owner, id));
    }
    return null;
  }

  // /projects/:id[/...]
  if (seg[0] === 'projects' && seg[1]) {
    const project = await ownedProject(ctx, owner, seg[1]);
    const id = project.id;
    const rest = seg.slice(2).join('/');

    if (!rest && m === 'GET') return json(await projectView(ctx, owner, id));
    if (!rest && m === 'DELETE') {
      await store.deleteProject(owner, id);
      return json({ deleted: true });
    }
    if (!rest && m === 'POST') {
      const input = await body<Record<string, unknown>>(req);
      const patch: Partial<ProjectRow> = {};
      const title = optText(input.title, 120, 'title');
      if (title !== undefined) {
        if (!title) throw bad('a project needs a title.');
        patch.title = title;
      }
      const deadline = optDate(input.deadline);
      if (deadline !== undefined) patch.deadline = deadline;
      const projectType = optText(input.projectType, 60, 'project type');
      if (projectType !== undefined) patch.projectType = projectType;
      const course = optText(input.course, 120, 'course');
      if (course !== undefined) patch.course = course;
      const reuseRules = optText(input.reuseRules, 1000, 'reuse rules');
      if (reuseRules !== undefined) patch.reuseRules = reuseRules;
      const summary = optText(input.summary, 600, 'summary');
      if (summary !== undefined) patch.summary = summary ?? '';
      await store.updateProject(owner, id, patch);
      return json(await projectView(ctx, owner, id));
    }

    if (rest === 'extract' && m === 'POST') {
      await store.updateProject(owner, id, { analysis: analysis('requirements') });
      const x = await extractProject(owner, project, deps(ctx));
      if (!x) {
        await store.updateProject(owner, id, { analysis: analysis('understanding') });
        return json({ status: 'invalid_ai_response', error: 'invalid_ai_response', message: 'compound could not pull requirements out of this brief. add them yourself, or try again.' }, 502);
      }
      return json(await projectView(ctx, owner, id));
    }

    if (rest === 'requirements' && m === 'POST') {
      const count = (await store.listRequirements(owner, id)).length;
      if (count >= MAX_REQUIREMENTS_EDITED) throw bad(`a project can have at most ${MAX_REQUIREMENTS_EDITED} requirements.`);
      const r = requirementInput(await body<Record<string, unknown>>(req), false) as RequirementInput;
      await store.addRequirement(owner, id, { title: r.title, detail: r.detail, origin: 'student', quote: null });
      return json(await projectView(ctx, owner, id));
    }

    if (rest === 'analyze' && m === 'POST') {
      const reqs = await store.listRequirements(owner, id);
      if (!reqs.length) throw bad('add at least one requirement first.');
      const over = await projectBudget(owner, deps(ctx), new Date(), 'analyze');
      if (over) return json({ status: 'budget', reason: over, error: 'budget', message: over }, 429);
      await store.logEvent(owner, 'project_analysis', { requirements: reqs.length });
      await store.updateProject(owner, id, { status: 'analyzing', analysis: analysis('searching', 0, reqs.length) });
      await embedRequirements(owner, id, deps(ctx));
      // Every requirement is evaluated again: a fresh analysis replaces earlier recommendations.
      await store.updateProject(owner, id, { analysis: analysis('evaluating', 0, reqs.length) });
      return json({ ...(await projectView(ctx, owner, id)), toClassify: reqs.map((r) => r.id) });
    }

    if (rest === 'finish' && m === 'POST') {
      const [reqs, recs] = await Promise.all([store.listRequirements(owner, id), store.listRecommendations(owner, id)]);
      await store.updateProject(owner, id, { analysis: analysis('preparing', recs.length, reqs.length) });
      await store.updateProject(owner, id, { status: 'ready', insight: findInsight(reqs, recs), analysis: analysis('done', recs.length, reqs.length) });
      return json(await projectView(ctx, owner, id));
    }

    if (rest === 'draft' && m === 'POST') {
      // Build my starting draft: a new Google Doc made by Compound (drive.file), linked to the project.
      const [reqs, recs] = await Promise.all([store.listRequirements(owner, id), store.listRecommendations(owner, id)]);
      if (!canDraft(recs)) throw bad('accept at least one suggestion from your past work first.');
      const accepted = recs.filter((r) => r.approvalStatus === 'accepted' && r.documentId).map((r) => r.documentId!);
      const sourceAccounts = await store.documentAccounts(owner, accepted);
      const choice = chooseDraftAccount(await store.listAccounts(owner), [...sourceAccounts.values()]);
      if (!choice) throw new HttpError(404, 'link a google account first.', 'not_found');
      if (!choice.ready) throw needsDraftAccess(choice.account);
      const over = await draftBudget(owner, deps(ctx), new Date(), ctx.budget.userDailyDrafts ?? DEFAULT_DAILY_DRAFTS);
      if (over) return json({ status: 'budget', reason: over, error: 'budget', message: over }, 429);
      // A token first, so a lost permission is found before any AI spend.
      const token = await ctx.tokens.get(choice.account.sub);
      await store.logEvent(owner, DRAFT_EVENT, { requirements: reqs.length });
      const sections = await buildSections(owner, project, reqs, recs, { chat: ctx.chat, store });
      const title = draftTitle(project.title);
      const file = await createGoogleDoc(token, choice.account.sub, title, draftHtml(project.title, sections), ctx.fetch ?? fetch);
      await store.linkDoc(owner, { docId: file.id, projectId: id, title, currentRequirementId: null });
      await store.logEvent(owner, 'draft_built', {
        sections: sections.length,
        adapted: sections.filter((s) => s.kind === 'adapted').length,
        failed: sections.filter((s) => s.kind === 'failed').length,
      });
      return json({ ...(await projectView(ctx, owner, id)), draft: { docId: file.id, link: file.webViewLink, title } });
    }

    if (rest === 'docs' && m === 'POST') {
      const input = await body<{ docId?: unknown; url?: unknown }>(req);
      let docId = typeof input.docId === 'string' ? input.docId : '';
      if (!docId && typeof input.url === 'string') docId = DOC_URL.exec(input.url.trim())?.[1] ?? '';
      if (!FILE_ID.test(docId)) throw bad('paste the link of a google doc.');
      if (docId === project.briefDocId) throw bad('that doc is the brief. attach the doc you are writing in.');
      const doc = await readOpenDoc(ctx, owner, docId, undefined).catch((e) => {
        if (e instanceof HttpError && e.code === 'not_a_doc') throw bad('only google docs can be attached.');
        throw e;
      });
      if (!doc) throw new HttpError(404, 'none of your linked google accounts can open that doc.', 'not_readable');
      await store.linkDoc(owner, { docId, projectId: id, title: doc.file.name, currentRequirementId: null });
      await store.logEvent(owner, 'doc_linked', {});
      return json(await projectView(ctx, owner, id));
    }
    if (seg[2] === 'docs' && seg[3] && seg.length === 4 && m === 'DELETE') {
      const link = await store.getDocLink(owner, seg[3]);
      if (!link || link.projectId !== id) throw notFound();
      await store.unlinkDoc(owner, seg[3]);
      return json(await projectView(ctx, owner, id));
    }
    throw notFound();
  }

  // /requirements/:id[/classify]
  if (seg[0] === 'requirements' && seg[1] && seg.length <= 3) {
    const r = await ownedRequirement(ctx, owner, seg[1]);
    const project = await ownedProject(ctx, owner, r.projectId);
    if (seg.length === 2 && m === 'POST') {
      const patch = requirementInput(await body<Record<string, unknown>>(req), true);
      const changed = (patch.title !== undefined && patch.title !== r.title) || (patch.detail !== undefined && patch.detail !== r.detail);
      if (changed) {
        // A changed requirement needs a fresh look; its old recommendation no longer applies.
        await store.updateRequirement(owner, r.id, { ...patch, embedding: null });
        await store.deleteRecommendationFor(owner, r.id);
      }
      return json(await projectView(ctx, owner, project.id));
    }
    if (seg.length === 2 && m === 'DELETE') {
      await store.deleteRequirement(owner, r.id);
      return json(await projectView(ctx, owner, project.id));
    }
    if (seg[2] === 'classify' && m === 'POST') {
      const existing = (await store.listRecommendations(owner, project.id)).find((x) => x.requirementId === r.id);
      // Re-running one requirement is allowed while the project is being analysed, or when it has no
      // recommendation yet (added or edited after the analysis). Otherwise it costs for nothing.
      if (existing && project.status !== 'analyzing') return json({ status: 'done', recommendation: stripRec(existing), reason: 'cached' });
      const outcome = await classifyRequirement(owner, project, r, deps(ctx));
      if (outcome.status === 'budget') return json({ ...outcome, error: 'budget', message: outcome.reason }, 429);
      if (project.status === 'analyzing') {
        const done = (await store.listRecommendations(owner, project.id)).length;
        await store.updateProject(owner, project.id, { analysis: analysis('evaluating', done, (await store.listRequirements(owner, project.id)).length) });
      }
      return json({ status: 'done', recommendation: stripRec(outcome.recommendation), reason: outcome.reason });
    }
    throw notFound();
  }

  // /recommendations/:id/decision and /checklist
  if (seg[0] === 'recommendations' && seg[1] && seg.length === 3 && m === 'POST') {
    const rec = await ownedRecommendation(ctx, owner, seg[1]);
    if (seg[2] === 'decision') {
      const input = await body<{ decision?: unknown }>(req);
      const decision = input.decision;
      if (decision !== 'accept' && decision !== 'reject' && decision !== 'undo') throw bad('decision must be accept, reject or undo.');
      if (rec.classification === 'new' && decision !== 'undo') throw bad('new work has nothing to approve.');
      const result = applyDecision(rec.approvalStatus, decision as Decision, await store.listFeedback(owner, rec.id));
      if ('error' in result) throw new HttpError(409, result.error, 'conflict');
      if (result.entry) {
        const now = new Date();
        await store.setApproval(owner, rec.id, result.next, now);
        await store.addFeedback(owner, rec.id, result.entry, result.undoes);
        // effort_records holds exactly the accepted recommendations: savings only count once approved.
        await store.setEffortRecord(owner, rec.projectId, rec.id, result.next === 'accepted' ? rec.effort.net : null);
        if (result.entry.action === 'accepted') await store.logEvent(owner, 'recommendation_accepted', { classification: rec.classification });
        if (result.entry.action === 'rejected') await store.logEvent(owner, 'recommendation_rejected', { classification: rec.classification });
        if (result.entry.action === 'undo') await store.logEvent(owner, 'recommendation_undone', { to: result.next });
        const project = await store.getProject(owner, rec.projectId);
        if (project?.status === 'ready') {
          const [reqs, recs] = await Promise.all([store.listRequirements(owner, rec.projectId), store.listRecommendations(owner, rec.projectId)]);
          await store.updateProject(owner, rec.projectId, { insight: findInsight(reqs, recs) });
        }
      }
      return json(await projectView(ctx, owner, rec.projectId));
    }
    if (seg[2] === 'checklist') {
      const input = await body<{ items?: unknown }>(req);
      await store.saveChecklist(owner, rec.id, parseChecklist(input.items));
      return json(await projectView(ctx, owner, rec.projectId));
    }
    throw notFound();
  }

  // GET /doc-project?docId=  (the side panel's project view, milestone 18)
  if (path === '/doc-project' && m === 'GET') {
    const docId = new URL(req.url).searchParams.get('docId') ?? '';
    if (!FILE_ID.test(docId)) throw bad('docId is missing.');
    const link = await store.getDocLink(owner, docId);
    const brief = await store.getBriefCheck(owner, docId);
    if (!link) return json({ link: null, brief: brief ? { isBrief: brief.isBrief && brief.confidence >= BRIEF_CONFIDENCE, title: brief.title, status: brief.status } : null });
    const view = await projectView(ctx, owner, link.projectId);
    return json({ link: { docId, projectId: link.projectId, currentRequirementId: link.currentRequirementId }, ...view });
  }

  // POST /briefs/status {docId, status}: the student's answer to "start a project from this brief?"
  if (path === '/briefs/status' && m === 'POST') {
    const input = await body<{ docId?: unknown; status?: unknown }>(req);
    if (typeof input.docId !== 'string' || !FILE_ID.test(input.docId)) throw bad('docId is missing.');
    if (input.status !== 'declined' && input.status !== 'dismissed') throw bad('Unknown status.');
    if (!(await store.setBriefStatus(owner, input.docId, input.status))) throw notFound();
    await store.logEvent(owner, input.status === 'declined' ? 'brief_declined' : 'brief_dismissed', {});
    return json({ ok: true });
  }

  return null;
}
