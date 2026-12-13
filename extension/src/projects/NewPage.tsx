// Milestones 11 and 12: start a project from an uploaded file, pasted text, a Google Doc or a
// description, with optional details. Steps 1 and 2 of the analysis run here.
import { useEffect, useState } from 'react';
import { PENDING_BRIEF_PREFIX } from '../shared/state';
import { isPageKey } from '../shared/sites';
import { ApiError, api } from '../background/api';
import { type ProjectView, type Route, type Stage, MAX_UPLOAD_BYTES, bytesToBase64, docIdFromLink, uploadType } from '../shared/projects';
import { AnalysisSteps } from '../ui/ProjectBits';
import { messageOf } from './useProject';

type Kind = 'upload' | 'paste' | 'description' | 'doc';

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'upload', label: 'upload a file' },
  { kind: 'paste', label: 'paste the brief' },
  { kind: 'doc', label: 'google doc link' },
  { kind: 'description', label: 'describe it' },
];

export function NewPage({ go, docId }: { go: (r: Route) => void; docId: string | null }) {
  const fromPage = isPageKey(docId);
  const [kind, setKind] = useState<Kind>(fromPage ? 'paste' : docId ? 'doc' : 'upload');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [link, setLink] = useState(docId && !fromPage ? `https://docs.google.com/document/d/${docId}/edit` : '');
  const [details, setDetails] = useState({ title: '', deadline: '', projectType: '', course: '', reuseRules: '' });
  // A brief from a page the student had open (a Canvas assignment): the background left its text in session storage.
  const [page, setPage] = useState<{ title: string; text: string } | null>(null);
  useEffect(() => {
    if (!fromPage || !docId) return;
    const key = `${PENDING_BRIEF_PREFIX}${docId}`;
    void chrome.storage.session.get(key).then((got) => {
      const p = got[key] as { title?: unknown; text?: unknown } | undefined;
      if (!p || typeof p.text !== 'string') return;
      const title = typeof p.title === 'string' ? p.title : '';
      setPage({ title, text: p.text });
      setText(p.text);
      setDetails((d) => ({ ...d, title: d.title || title.slice(0, 120) }));
    });
  }, [fromPage, docId]);
  const [showDetails, setShowDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);

  const ready =
    (kind === 'upload' && file !== null) || ((kind === 'paste' || kind === 'description') && text.trim().split(/\s+/).length >= 5) || (kind === 'doc' && docIdFromLink(link) !== null);

  async function source(): Promise<Record<string, unknown>> {
    if (kind === 'upload') {
      if (!file) throw new Error('choose a file.');
      if (file.size > MAX_UPLOAD_BYTES) throw new Error('that file is over 10 mb.');
      const mimeType = uploadType(file.name, file.type);
      if (!mimeType) throw new Error('upload a pdf, word (.docx) or text file.');
      return { kind, name: file.name, mimeType, data: bytesToBase64(new Uint8Array(await file.arrayBuffer())) };
    }
    if (kind === 'doc') return { kind, docId: docIdFromLink(link) };
    if (kind === 'paste' && page && docId) return { kind: 'page', text, title: page.title, pageKey: docId };
    return { kind, text };
  }

  async function start() {
    setError(null);
    let src: Record<string, unknown>;
    try {
      src = await source();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'check the brief.');
      return;
    }
    setStage('understanding');
    let id: string | null = null;
    try {
      const opt = (v: string) => (v.trim() ? v.trim() : undefined);
      const created = await api<ProjectView>('/projects', {
        body: { source: src, title: opt(details.title), deadline: opt(details.deadline), projectType: opt(details.projectType), course: opt(details.course), reuseRules: opt(details.reuseRules) },
      });
      id = created.project.id;
      if (fromPage && docId) void chrome.storage.session.remove(`${PENDING_BRIEF_PREFIX}${docId}`);
      setStage('requirements');
      await api<ProjectView>(`/projects/${id}/extract`, { method: 'POST' });
      go({ name: 'project', id, requirementId: null });
    } catch (e) {
      // The project exists once step 1 is done: go to it, where the student can add requirements by hand.
      if (id && e instanceof ApiError) go({ name: 'project', id, requirementId: null });
      else {
        setStage(null);
        setError(messageOf(e));
      }
    }
  }

  if (stage) {
    return (
      <div className="page-narrow">
        <h1 className="display-m">starting your project</h1>
        <AnalysisSteps stage={stage} done={0} total={0} />
        <p className="small secondary" style={{ margin: 0 }}>next, you check the requirements compound found before it looks through your past work.</p>
      </div>
    );
  }

  return (
    <div className="page-narrow">
      <div className="stack-2">
        <h1 className="display-m">new project</h1>
        <p className="secondary" style={{ margin: 0 }}>add the brief. compound pulls out the requirements, then you check them before it looks through your past work.</p>
      </div>

      <div className="segmented" role="tablist" aria-label="how to add the brief">
        {KINDS.map((k) => (
          <button key={k.kind} role="tab" aria-selected={kind === k.kind} className={kind === k.kind ? 'seg seg-on' : 'seg'} onClick={() => setKind(k.kind)}>
            {k.label}
          </button>
        ))}
      </div>

      <section className="form-block" role="tabpanel">
        {kind === 'upload' && (
          <label className="drop">
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <span className={file ? 'strong as-is' : 'strong'}>{file ? file.name : 'choose a pdf, word or text file'}</span>
            <span className="caption secondary">{file ? `${Math.max(1, Math.round(file.size / 1024))} kb` : 'up to 10 mb. compound keeps the text, not the file.'}</span>
          </label>
        )}
        {kind === 'paste' && (
          <label className="field-label">
            <span className="small secondary">the text of the brief</span>
            <textarea className="field area" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="paste the assignment or competition brief" />
            {page && <span className="caption secondary">the assignment you had open. edit it if you like.</span>}
          </label>
        )}
        {kind === 'description' && (
          <label className="field-label">
            <span className="small secondary">what is the project? a few lines are enough</span>
            <textarea className="field area" rows={5} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. a 2,000-word report on the market for campus meal plans, due in three weeks" />
          </label>
        )}
        {kind === 'doc' && (
          <label className="field-label">
            <span className="small secondary">link to the google doc with the brief</span>
            <input className="field" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/document/d/…" />
            {docId && <span className="caption secondary">the brief you had open.</span>}
          </label>
        )}
      </section>

      <section className="form-block">
        <button className="link disclose" style={{ textDecoration: 'none', alignSelf: 'flex-start' }} aria-expanded={showDetails} onClick={() => setShowDetails((s) => !s)}>
          {showDetails ? 'hide details' : 'add details (optional)'}
        </button>
        {showDetails && (
          <div className="details-grid">
            <label className="field-label">
              <span className="small secondary">title</span>
              <input className="field" maxLength={120} value={details.title} onChange={(e) => setDetails({ ...details, title: e.target.value })} />
            </label>
            <label className="field-label">
              <span className="small secondary">deadline</span>
              <input className="field" type="date" value={details.deadline} onChange={(e) => setDetails({ ...details, deadline: e.target.value })} />
            </label>
            <label className="field-label">
              <span className="small secondary">project type</span>
              <input className="field" maxLength={60} placeholder="essay, report, pitch…" value={details.projectType} onChange={(e) => setDetails({ ...details, projectType: e.target.value })} />
            </label>
            <label className="field-label">
              <span className="small secondary">course</span>
              <input className="field" maxLength={120} value={details.course} onChange={(e) => setDetails({ ...details, course: e.target.value })} />
            </label>
            <label className="field-label details-wide">
              <span className="small secondary">reuse rules</span>
              <textarea className="field area" rows={3} maxLength={1000} placeholder="what may you reuse? e.g. your course's policy on reusing past coursework" value={details.reuseRules} onChange={(e) => setDetails({ ...details, reuseRules: e.target.value })} />
            </label>
          </div>
        )}
      </section>

      {error && <p className="small error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
      <div className="panel-row">
        <button className="btn btn-primary" disabled={!ready} onClick={() => void start()}>start</button>
        <a className="btn btn-ghost" href="#/projects">cancel</a>
      </div>
    </div>
  );
}
