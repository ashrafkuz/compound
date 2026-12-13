// Milestones 15 and 18 in the side panel: the project the open doc belongs to, which requirement the
// student is on, and the past work chosen for it. Or: attach this doc to a project, or start one from it.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../background/api';
import type { DocResults } from '../shared/docCheck';
import { type DocProject, type ProjectSummary, type ProjectView as View, APPROVAL_LABEL, CLASS_LABEL, headline, isSafeLink, recFor, shownClass } from '../shared/projects';
import { type AuthState, STORAGE_KEYS } from '../shared/state';
import { CheckFirstPill, ClassPill, CountBar } from '../ui/ProjectBits';
import { openProjectsPage, useActiveTab, useOnline } from './DocView';

/** Re-reads when a new check of this doc finishes (it may have moved the current requirement). */
function useCheckedAt(docId: string | null): number | undefined {
  const [at, setAt] = useState<number | undefined>();
  useEffect(() => {
    const read = (r: DocResults | undefined) => setAt(docId ? r?.[docId]?.checkedAt : undefined);
    void chrome.storage.local.get(STORAGE_KEYS.docResults).then((got) => read(got[STORAGE_KEYS.docResults] as DocResults | undefined));
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[STORAGE_KEYS.docResults]) read(changes[STORAGE_KEYS.docResults]!.newValue as DocResults | undefined);
    };
    chrome.storage.onChanged.addListener(on);
    return () => chrome.storage.onChanged.removeListener(on);
  }, [docId]);
  return at;
}

export function ProjectView({ auth }: { auth: AuthState }) {
  const docId = useActiveTab().key;
  const online = useOnline();
  const checkedAt = useCheckedAt(docId);
  const [data, setData] = useState<DocProject | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState('');
  const connected = auth.status === 'connected';

  const load = useCallback(async () => {
    if (!docId || !connected) return;
    try {
      const d = await api<DocProject>(`/doc-project?docId=${encodeURIComponent(docId)}`);
      setData(d);
      setError(null);
      if (!d.link) {
        const list = await api<{ projects: ProjectSummary[] }>('/projects');
        setProjects(list.projects);
        setChoice((c) => c || list.projects[0]?.id || '');
      }
    } catch {
      setError('compound could not load the project for this doc. try again in a moment.');
    } finally {
      setLoadedFor(docId);
    }
  }, [docId, connected]);

  useEffect(() => {
    void load();
  }, [load, checkedAt, online]);

  if (!connected) return <Note text="connect google to use projects." />;
  if (!online) return <Note text="you're offline. projects load again when you're back." alert />;
  if (!docId) {
    return (
      <div className="view">
        <Note text="open a google doc to see which project it belongs to. projects start from a brief: upload it, paste it, or describe the project." />
        <div className="panel-row">
          <button className="btn btn-secondary" onClick={() => openProjectsPage('/projects/new')}>new project</button>
          <button className="link small" onClick={() => openProjectsPage('/projects')}>all projects</button>
        </div>
      </div>
    );
  }
  if (loadedFor !== docId || !data) return error ? <Note text={error} alert /> : <Note text="looking up this doc." loading />;

  if (data.link && data.project && data.requirements && data.recommendations && data.totals) {
    return <Linked data={data as DocProject & View} docId={docId} busy={busy} onDetach={async () => {
      setBusy(true);
      try {
        await api(`/projects/${data.link!.projectId}/docs/${encodeURIComponent(docId)}`, { method: 'DELETE' });
        await load();
      } finally {
        setBusy(false);
      }
    }} />;
  }

  const isBrief = Boolean(data.brief?.isBrief);
  return (
    <div className="view">
      {isBrief ? (
        <>
          <div className="state" role="status">
            <p>
              this doc looks like a brief{data.brief?.title ? <>: <span className="as-is">{data.brief.title}</span></> : null}. compound can pull out its requirements and show which ones your past work already covers.
            </p>
          </div>
          <button className="btn btn-primary btn-block" onClick={() => openProjectsPage(`/projects/new?doc=${encodeURIComponent(docId)}`)}>start a project from this brief</button>
        </>
      ) : projects && projects.length ? (
        <section className="panel-section" aria-labelledby="attach-title">
          <h2 className="small strong section-title" id="attach-title">attach this doc to a project</h2>
          <p className="small secondary" style={{ margin: 0 }}>while you write, compound works out which requirement you're on and points you to the past work you chose for it.</p>
          <select className="field" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="project">
            {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
          <button
            className="btn btn-primary btn-block"
            disabled={busy || !choice}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api(`/projects/${choice}/docs`, { body: { docId } });
                await load();
              } catch (e) {
                setError(e instanceof Error ? e.message.toLowerCase() : 'this doc could not be attached.');
              } finally {
                setBusy(false);
              }
            }}
          >
            attach this doc
          </button>
          {error && <p className="small error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
          <button className="link small secondary" onClick={() => openProjectsPage('/projects/new')}>or start a new project</button>
        </section>
      ) : (
        <>
          <Note text="no projects yet. start one from a brief, then attach the doc you write in." />
          <button className="btn btn-primary btn-block" onClick={() => openProjectsPage('/projects/new')}>new project</button>
        </>
      )}
    </div>
  );
}

function Linked({ data, docId, busy, onDetach }: { data: DocProject & View; docId: string; busy: boolean; onDetach: () => void }) {
  const { project, requirements, totals } = data;
  const currentId = data.link?.currentRequirementId ?? null;
  const current = requirements.find((r) => r.id === currentId);
  const rec = current ? recFor(data, current.id) : undefined;
  const cls = shownClass(rec);
  const left = rec?.remainingActions.filter((a) => !a.done).length ?? 0;
  return (
    <div className="view">
      <section className="panel-section" aria-labelledby="proj-title">
        <span className="label">this doc is part of</span>
        <p className="title as-is" id="proj-title" style={{ margin: 0 }}>{project.title}</p>
        <p className="small" style={{ margin: 0 }}>{headline(totals)}</p>
        <CountBar totals={totals} compact />
      </section>

      <section className="match" aria-labelledby="on-title">
        <span className="match-kicker">you're on</span>
        {current ? (
          <>
            <div className="stack-2">
              <p className="title as-is" id="on-title" style={{ margin: 0 }}>{current.title}</p>
              <span className="pill-row">
                {cls && <ClassPill cls={cls} />}
                {rec?.checkFirst && rec.approvalStatus !== 'rejected' && <CheckFirstPill />}
              </span>
            </div>
            {rec?.source && rec.classification !== 'new' ? (
              <div className="stack-1">
                <p className="small" style={{ margin: 0 }}>
                  <span className="secondary">{rec.approvalStatus === 'accepted' ? 'using' : 'suggested'}:</span>{' '}
                  <span className="as-is">{rec.source.fileName}{rec.location ? `, ${rec.location}` : ''}</span>
                </p>
                <p className="caption secondary" style={{ margin: 0 }}>{APPROVAL_LABEL[rec.approvalStatus]}{left ? ` · ${left} ${left === 1 ? 'step' : 'steps'} left` : ''}</p>
                <div className="panel-row">
                  {isSafeLink(rec.source.link) && <a className="link small" href={rec.source.link} target="_blank" rel="noreferrer">open the past work</a>}
                  <button className="link small" onClick={() => openProjectsPage(`/projects/${project.id}/compare/${rec.id}`)}>side by side</button>
                </div>
              </div>
            ) : (
              <p className="small secondary" style={{ margin: 0 }}>{rec ? `${CLASS_LABEL.new}${left ? `: ${left} ${left === 1 ? 'step' : 'steps'} left` : ''}` : 'not analysed yet.'}</p>
            )}
            <p className="caption tertiary" style={{ margin: 0 }}>compound's guess, from what you wrote last.</p>
          </>
        ) : (
          <p className="small secondary" id="on-title" style={{ margin: 0 }}>compound works out which requirement you're on once you've written a bit more.</p>
        )}
      </section>

      <section className="panel-section" aria-labelledby="reqs-title">
        <h2 className="caption secondary section-title" id="reqs-title">requirements</h2>
        <ul className="history">
          {requirements.map((r) => {
            const c = shownClass(recFor(data, r.id));
            return (
              <li key={r.id} className={r.id === currentId ? 'side-req side-req-on' : 'side-req'}>
                <button className="link small side-req-name as-is" aria-current={r.id === currentId ? 'step' : undefined} title={r.id === currentId ? "you're here" : undefined} onClick={() => openProjectsPage(`/projects/${project.id}/r/${r.id}`)}>{r.title}</button>
                <span className="pill-row">
                  {c ? <ClassPill cls={c} /> : <span className="caption tertiary">not analysed</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <button className="btn btn-primary btn-block" onClick={() => openProjectsPage(`/projects/${project.id}${currentId ? `/r/${currentId}` : ''}`)}>open the project</button>
      <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={onDetach} disabled={busy} aria-label={`detach this doc (${docId}) from the project`}>detach this doc</button>
    </div>
  );
}

function Note({ text, alert, loading }: { text: string; alert?: boolean; loading?: boolean }) {
  return (
    <div className="state" role={alert ? 'alert' : 'status'}>
      {loading ? <span className="spinner" aria-hidden="true" /> : null}
      <p style={{ margin: 0 }} className={loading ? 'secondary' : undefined}>{text}</p>
    </div>
  );
}
