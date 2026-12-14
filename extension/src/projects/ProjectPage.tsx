// Milestones 12, 13, 15, 17 and 18: review requirements, run the analysis, and the project workspace.
import { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { ApiError, api } from '../background/api';
import { send } from '../shared/messages';
import {
  type DraftReply,
  type Progress,
  type ProjectView,
  type Route,
  APPROVAL_LABEL,
  buildDraft,
  canBuildDraft,
  docIdFromLink,
  formatMinutes,
  headline,
  isSafeLink,
  recFor,
  runAnalysis,
  shownClass,
  unanalysed,
} from '../shared/projects';
import { AnalysisSteps, CheckFirstPill, ClassPill, CountBar } from '../ui/ProjectBits';
import { Inspector } from './Inspector';
import { RequirementsEditor } from './RequirementsEditor';
import { messageOf, shortDate, useProject } from './useProject';

const BRIEF_WORD: Record<ProjectView['project']['briefKind'], string> = { doc: 'google doc', upload: 'uploaded file', paste: 'pasted text', description: 'your description' };

export function ProjectPage({ id, requirementId, go }: { id: string; requirementId: string | null; go: (r: Route) => void }) {
  const { view, setView, error, setError, notFound, saving, act, load } = useProject(id);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [editing, setEditing] = useState(false);

  async function analyse(resume?: string[]) {
    setError(null);
    setProgress({ stage: resume ? 'evaluating' : 'searching', done: 0, total: resume?.length ?? 0 });
    try {
      const next = await runAnalysis((p, init) => api(p, init), id, setProgress, resume ? { resume } : {});
      setView(next);
      setEditing(false);
    } catch (e) {
      setError(messageOf(e));
      await load(); // what finished is kept; the rest can be resumed
    } finally {
      setProgress(null);
    }
  }

  async function retryExtract() {
    setProgress({ stage: 'requirements', done: 0, total: 0 });
    await act(`/projects/${id}/extract`);
    setProgress(null);
  }

  if (notFound) return <div className="page-narrow"><div className="state" role="status"><p style={{ margin: 0 }}>this project doesn't exist, or it was deleted.</p></div><a className="link small" href="#/projects">all projects</a></div>;
  if (!view) {
    return error ? (
      <div className="page-narrow"><div className="state" role="alert"><p style={{ margin: 0 }}>{error}</p></div><button className="btn btn-secondary" onClick={() => void load()}>try again</button></div>
    ) : (
      <div className="page-narrow"><div className="state" role="status"><span className="spinner" aria-hidden="true" /><p style={{ margin: 0 }} className="secondary">loading the project.</p></div></div>
    );
  }

  const { project, requirements, totals } = view;

  // The analysis sequence, while it runs (steps 3 to 5, or a retried step 2).
  if (progress) {
    return (
      <div className="page-narrow">
        <div className="stack-2">
          <span className="label as-is">{project.title}</span>
          <h1 className="display-m">analysing your project</h1>
        </div>
        <AnalysisSteps stage={progress.stage} done={progress.done} total={progress.total} />
        <p className="small secondary" style={{ margin: 0 }}>compound looks at each requirement on its own, so this takes a little while. if you close this page, what is done is kept and you can carry on later.</p>
      </div>
    );
  }

  const editor = (
    <RequirementsEditor
      requirements={requirements}
      disabled={saving}
      onSave={(rid, patch) => void act(`/requirements/${rid}`, { body: patch })}
      onDelete={(rid) => void act(`/requirements/${rid}`, { method: 'DELETE' })}
      onAdd={async (r) => Boolean(await act(`/projects/${id}/requirements`, { body: r }))}
    />
  );

  // Draft: steps 1 and 2 are done; the student checks the requirements before anything else runs.
  if (project.status === 'draft') {
    const noReqs = requirements.length === 0;
    return (
      <div className="page-narrow">
        <ProjectHeader view={view} />
        <AnalysisSteps stage={noReqs ? 'requirements' : 'searching'} done={0} total={0} yourTurn={noReqs ? 'your turn: add the requirements' : 'your turn: check the requirements'} />
        <section className="stack-3">
          <h2 className="title">check the requirements</h2>
          <p className="small secondary" style={{ margin: 0 }}>
            {noReqs
              ? 'compound could not pull requirements out of this brief. add them yourself, or try again.'
              : `compound found ${requirements.length}. edit, add or delete them. nothing is searched until you go on.`}
          </p>
          {noReqs && <div><button className="btn btn-secondary" onClick={() => void retryExtract()} disabled={saving}>try again</button></div>}
          {editor}
        </section>
        <BriefDetails view={view} />
        {error && <p className="small error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="panel-row sticky-actions">
          <button className="btn btn-primary" onClick={() => void analyse()} disabled={saving || noReqs}>look through my past work</button>
          <span className="caption tertiary">this counts toward your daily project limit.</span>
        </div>
      </div>
    );
  }

  const left = unanalysed(view);
  const selectedId = requirementId && requirements.some((r) => r.id === requirementId) ? requirementId : requirements[0]?.id ?? null;
  const selected = requirements.find((r) => r.id === selectedId);
  const selectedRec = selected ? recFor(view, selected.id) : undefined;

  return (
    <div className="workspace">
      <div className="ws-left">
        <ProjectHeader view={view} />

        {project.status === 'analyzing' && (
          <div className="state" role="status">
            <div className="stack-2">
              <p style={{ margin: 0 }}>the analysis stopped before it finished. {left.length ? `${left.length} ${left.length === 1 ? 'requirement is' : 'requirements are'} left.` : ''}</p>
              <div><button className="btn btn-secondary" onClick={() => void analyse(left)} disabled={saving}>carry on</button></div>
            </div>
          </div>
        )}

        <section className="stack-3" aria-labelledby="headline">
          <p className="title" id="headline" style={{ margin: 0 }}>{headline(totals)}</p>
          <CountBar totals={totals} />
          <div className="effort">
            {totals.accepted ? (
              <p style={{ margin: 0 }}>
                <span className="strong num">about {formatMinutes(totals.effortAvoidedMinutes)}</span> <span className="small secondary">estimated effort avoided, from the {totals.accepted} {totals.accepted === 1 ? 'recommendation' : 'recommendations'} you chose to use.</span>
              </p>
            ) : (
              <p className="small secondary" style={{ margin: 0 }}>no effort counted yet. only past work you choose to use counts, and the figure is an estimate.</p>
            )}
            {totals.pending > 0 && <p className="caption secondary num" style={{ margin: 0 }}>{totals.pending} to review{totals.checkFirst ? ` · ${totals.checkFirst} to check first` : ''}</p>}
          </div>
        </section>

        {project.insight && (
          <aside className="insight" aria-label="insight">
            <span className="pill pill-insight">insight</span>
            <p className="small as-is" style={{ margin: 0 }}>{project.insight.text}</p>
          </aside>
        )}

        {canBuildDraft(view) && <StartingDraft id={id} onBuilt={setView} />}

        <section className="stack-3" aria-labelledby="reqs-title">
          <div className="row-between">
            <h2 className="section-title" id="reqs-title">requirements</h2>
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing((e) => !e)}>{editing ? 'done editing' : 'edit'}</button>
          </div>
          {editing ? (
            <>
              {editor}
              <p className="caption secondary" style={{ margin: 0 }}>a changed or new requirement is looked at again when you ask.</p>
            </>
          ) : (
            <ul className="req-list">
              {requirements.map((r) => {
                const rec = recFor(view, r.id);
                const cls = shownClass(rec);
                return (
                  <li key={r.id}>
                    <a className={r.id === selectedId ? 'req-row req-on' : 'req-row'} href={`#/projects/${id}/r/${r.id}`} aria-current={r.id === selectedId ? 'true' : undefined}>
                      <span className="req-row-main">
                        <span className="strong as-is">{r.title}</span>
                        <span className={rec?.source ? 'caption secondary req-asset as-is' : 'caption tertiary req-asset'}>{rec?.source ? rec.source.fileName : rec ? 'no past work used' : 'not analysed'}</span>
                      </span>
                      <span className="req-row-side">
                        <span className="pill-row">
                          {cls && <ClassPill cls={cls} />}
                          {rec?.checkFirst && rec.approvalStatus !== 'rejected' && <CheckFirstPill />}
                        </span>
                        {rec && rec.classification !== 'new' && (
                          <span className="caption tertiary num">~{formatMinutes(rec.effort.net)} · {APPROVAL_LABEL[rec.approvalStatus]}</span>
                        )}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
          {left.length > 0 && project.status === 'ready' && (
            <div className="panel-row">
              <button className="btn btn-secondary" onClick={() => void analyse(left)} disabled={saving}>look for past work for {left.length} {left.length === 1 ? 'requirement' : 'requirements'}</button>
            </div>
          )}
        </section>

        <WorkingDocs view={view} saving={saving} act={act} />
        <BriefDetails view={view} />
        <DangerZone onDelete={async () => {
          await api(`/projects/${id}`, { method: 'DELETE' });
          go({ name: 'list' });
        }} />
        {error && <p className="small error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
      </div>

      <div className="ws-right">
        {selected ? (
          <Inspector
            requirement={selected}
            rec={selectedRec}
            saving={saving}
            onDecision={(d) => selectedRec && void act(`/recommendations/${selectedRec.id}/decision`, { body: { decision: d } })}
            onChecklist={(items) => {
              if (!selectedRec) return;
              // Shown at once; the server's answer replaces it.
              setView({ ...view, recommendations: view.recommendations.map((r) => (r.id === selectedRec.id ? { ...r, remainingActions: items } : r)) });
              void act(`/recommendations/${selectedRec.id}/checklist`, { body: { items } });
            }}
            onAnalyse={() => void analyse([selected.id])}
            onCompare={() => selectedRec && go({ name: 'compare', id, recommendationId: selectedRec.id })}
          />
        ) : (
          <div className="state" role="status"><p style={{ margin: 0 }} className="secondary">add a requirement to begin.</p></div>
        )}
      </div>
    </div>
  );
}

function ProjectHeader({ view }: { view: ProjectView }) {
  const p = view.project;
  const meta = [p.deadline ? `due ${shortDate(p.deadline)}` : null, p.course, p.projectType].filter(Boolean).join(' · ');
  return (
    <header className="stack-2">
      <a className="small link-quiet" href="#/projects">← projects</a>
      <h1 className="display-m as-is">{p.title}</h1>
      {p.summary && <p className="secondary as-is" style={{ margin: 0 }}>{p.summary}</p>}
      {meta && <p className="small num as-is meta-line" style={{ margin: 0 }}>{meta}</p>}
      <p className="caption tertiary" style={{ margin: 0 }}>
        brief: <span className={p.briefName ? 'as-is' : undefined}>{p.briefName ?? BRIEF_WORD[p.briefKind]}</span> ({BRIEF_WORD[p.briefKind]}, {p.briefWords} words)
        {p.briefLink && isSafeLink(p.briefLink) && (
          <>
            {' · '}
            <a className="link" href={p.briefLink} target="_blank" rel="noreferrer">open</a>
          </>
        )}
      </p>
    </header>
  );
}

function BriefDetails({ view }: { view: ProjectView }) {
  const d = view.project.details;
  const groups: [string, string[]][] = [
    ['deliverables', d.deliverables],
    ['evaluation criteria', d.evaluationCriteria],
    ['learning objectives', d.learningObjectives],
    ['constraints', d.constraints],
    ['deadlines in the brief', d.deadlines],
    ['evidence needed', d.evidenceNeeded],
    ['dependencies', d.dependencies],
  ];
  const shown = groups.filter(([, xs]) => xs.length);
  if (!shown.length && !view.project.objective) return null;
  return (
    <details className="brief-details">
      <summary><span className="disclose">from the brief</span></summary>
      <div className="stack-3">
        {view.project.objective && <p className="small" style={{ margin: 0 }}><span className="secondary">objective:</span> <span className="as-is">{view.project.objective}</span></p>}
        {shown.map(([label, xs]) => (
          <div key={label}>
            <p className="label">{label}</p>
            <ul className="bullets small as-is">{xs.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Milestone 18: working docs attached to the project, by pasted link (or from the side panel). */
function WorkingDocs({ view, saving, act }: { view: ProjectView; saving: boolean; act: (p: string, i?: { method?: string; body?: unknown }) => Promise<ProjectView | null> }) {
  const [link, setLink] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const titles = new Map(view.requirements.map((r) => [r.id, r.title]));
  useEffect(() => setNote(null), [link]);
  return (
    <section className="stack-3" aria-labelledby="docs-title">
      <h2 className="section-title" id="docs-title">working docs</h2>
      {view.docs.length ? (
        <ul className="doc-list">
          {view.docs.map((d) => (
            <li key={d.docId} className="doc-row">
              <span className="stack-1">
                <a className="link small" href={`https://docs.google.com/document/d/${encodeURIComponent(d.docId)}/edit`} target="_blank" rel="noreferrer">
                  <span className={d.title ? 'as-is' : undefined}>{d.title ?? 'google doc'}</span> <ExternalLink size={12} />
                </a>
                <span className="caption tertiary">{d.currentRequirementId && titles.get(d.currentRequirementId) ? <>last on: <span className="as-is">{titles.get(d.currentRequirementId)}</span></> : 'compound works out which requirement you are on as you write.'}</span>
              </span>
              <button className="icon-btn" aria-label="detach this doc" disabled={saving} onClick={() => void act(`/projects/${view.project.id}/docs/${encodeURIComponent(d.docId)}`, { method: 'DELETE' })}>
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small secondary" style={{ margin: 0 }}>attach the google doc you are writing in. while you write, compound points you to the past work you chose for that part.</p>
      )}
      <div className="check-add">
        <input className="field" placeholder="paste a google doc link" value={link} onChange={(e) => setLink(e.target.value)} />
        <button
          className="btn btn-secondary"
          disabled={saving || !docIdFromLink(link)}
          onClick={async () => {
            const next = await act(`/projects/${view.project.id}/docs`, { body: { url: link } });
            if (next) setLink('');
            else setNote('that doc could not be attached.');
          }}
        >
          attach
        </button>
      </div>
      {note && <p className="caption secondary" style={{ margin: 0 }}>{note}</p>}
    </section>
  );
}

/** Build my starting draft: a new Google Doc made by Compound, from the suggestions the student accepted. */
function StartingDraft({ id, onBuilt }: { id: string; onBuilt: (v: ProjectView) => void }) {
  const [state, setState] = useState<'idle' | 'building' | 'asking'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<DraftReply['draft'] | null>(null);

  async function build() {
    setError(null);
    setState('building');
    try {
      const reply = await buildDraft(
        (p, init) => api<DraftReply>(p, init),
        async (account) => {
          setState('asking');
          const r = await send({ type: 'auth/grantDraftAccess', account });
          if (!r.ok) throw new Error(r.error ?? 'google permission did not finish, so no draft was made.');
          setState('building');
        },
        id,
      );
      const { draft, ...view } = reply;
      onBuilt(view);
      setMade(draft);
      if (isSafeLink(draft.link)) await chrome.tabs.create({ url: draft.link });
    } catch (e) {
      setError(e instanceof ApiError || !(e instanceof Error) ? messageOf(e) : e.message);
    } finally {
      setState('idle');
    }
  }

  const busy = state !== 'idle';
  return (
    <section className="draft-box stack-3" aria-labelledby="draft-title">
      <h2 className="section-title" id="draft-title">starting draft</h2>
      <p className="small secondary" style={{ margin: 0 }}>
        compound makes a new google doc with a section for each requirement: drafts adapted from the past work you accepted, and steps for the new parts.
      </p>
      <p className="caption tertiary" style={{ margin: 0 }}>
        ai drafts these from your own files. rewrite them in your own words, check every [check] mark, and follow your course's ai policy. each build makes a new doc.
      </p>
      <div className="panel-row">
        <button className="btn btn-primary" onClick={() => void build()} disabled={busy}>
          {busy && <span className="spinner spinner-sm" aria-hidden="true" />}
          {state === 'asking' ? 'waiting for google' : state === 'building' ? 'building your draft' : made ? 'build a new draft' : 'build my starting draft'}
        </button>
        {made && isSafeLink(made.link) && (
          <a className="link small" href={made.link} target="_blank" rel="noreferrer">
            open <span className="as-is">{made.title}</span> <ExternalLink size={12} />
          </a>
        )}
      </div>
      {state === 'building' && <p className="caption secondary" role="status" style={{ margin: 0 }}>this takes up to a minute. you can keep working.</p>}
      {state === 'asking' && <p className="caption secondary" role="status" style={{ margin: 0 }}>google asks once to let compound create docs. compound can only edit the docs it creates.</p>}
      {error && <p className="small error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
    </section>
  );
}

function DangerZone({ onDelete }: { onDelete: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <section className="danger-zone">
      {confirm ? (
        <div className="panel-row">
          <span className="small">delete this project, its requirements and your decisions? your past files are not touched.</span>
          <button className="btn btn-danger" onClick={() => void onDelete()}>delete project</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>keep it</button>
        </div>
      ) : (
        <button className="btn btn-ghost btn-sm" style={{ marginLeft: -12 }} onClick={() => setConfirm(true)}>delete project</button>
      )}
    </section>
  );
}

