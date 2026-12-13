import { useEffect, useState } from 'react';
import { api } from '../background/api';
import { type ProjectSummary, type Route, headline } from '../shared/projects';
import { CountBar } from '../ui/ProjectBits';
import { messageOf, shortDate } from './useProject';

const STATUS_WORD: Record<ProjectSummary['status'], string> = {
  draft: 'requirements to review',
  analyzing: 'analysis not finished',
  ready: 'ready',
};

export function ListPage({ go }: { go: (r: Route) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ projects: ProjectSummary[] }>('/projects')
      .then((r) => setProjects(r.projects))
      .catch((e) => setError(messageOf(e)));
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="display-m">projects</h1>
          <p className="secondary" style={{ margin: 0 }}>start from a brief. compound finds which requirements your past work already covers.</p>
        </div>
        <button className="btn btn-primary" onClick={() => go({ name: 'new', docId: null })}>new project</button>
      </div>

      {error && <div className="state" role="alert"><p style={{ margin: 0 }}>{error}</p></div>}
      {!projects && !error && <div className="state" role="status"><span className="spinner" aria-hidden="true" /><p style={{ margin: 0 }} className="secondary">loading your projects.</p></div>}
      {projects && projects.length === 0 && (
        <div className="state" role="status">
          <p style={{ margin: 0 }} className="secondary">no projects yet. start one from a brief: upload it, paste it, link the google doc, or describe the project in a few lines.</p>
        </div>
      )}
      {projects && projects.length > 0 && (
        <ul className="project-list">
          {projects.map((p) => (
            <li key={p.id}>
              <a className="project-card" href={`#/projects/${p.id}`}>
                <div className="project-card-top">
                  <span className={p.status === 'ready' ? 'status-dot status-ready' : 'status-dot'}>{STATUS_WORD[p.status]}</span>
                  <p className="title as-is clamp-2" style={{ margin: 0 }}>{p.title}</p>
                </div>
                {p.summary && <p className="small secondary clamp-2 as-is" style={{ margin: 0 }}>{p.summary}</p>}
                {p.status === 'ready' && <p className="small" style={{ margin: 0 }}>{headline(p.totals)}</p>}
                {p.status === 'ready' && <CountBar totals={p.totals} compact />}
                <p className="caption tertiary num project-card-foot" style={{ margin: 0 }}>
                  {p.deadline ? `due ${shortDate(p.deadline)} · ` : ''}started {shortDate(p.createdAt)}
                </p>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
