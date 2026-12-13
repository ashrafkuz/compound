// Milestone 19: side-by-side adaptation. Three columns: previous work, current requirement, transfer
// status. Below, the remaining-work checklist the student ticks and edits. Compound provides references
// and checks; it never writes the deliverable.
import { ExternalLink } from 'lucide-react';
import { type Route, type TransferStatus, TRANSFER_LABEL, isSafeLink, shownClass } from '../shared/projects';
import { CheckFirstPill, Checklist, ClassPill } from '../ui/ProjectBits';
import { useProject } from './useProject';

const TRANSFER_CLASS: Record<TransferStatus, string> = {
  transfers_directly: 'pill-quiet',
  new_input_needed: 'pill-adapt',
  better_evidence_available: 'pill-adapt',
  verify_assumptions: 'pill-review',
  does_not_transfer: 'pill-new',
};

export function ComparePage({ id, recommendationId, go }: { id: string; recommendationId: string; go: (r: Route) => void }) {
  const { view, setView, error, notFound, saving, act } = useProject(id);
  if (notFound) return <div className="page-narrow"><div className="state" role="status"><p style={{ margin: 0 }}>this project doesn't exist, or it was deleted.</p></div></div>;
  if (!view) return <div className="page-narrow"><div className="state" role={error ? 'alert' : 'status'}>{!error && <span className="spinner" aria-hidden="true" />}<p style={{ margin: 0 }} className="secondary">{error ?? 'loading.'}</p></div></div>;
  const rec = view.recommendations.find((r) => r.id === recommendationId);
  const req = rec ? view.requirements.find((r) => r.id === rec.requirementId) : undefined;
  if (!rec || !req) {
    return (
      <div className="page-narrow">
        <div className="state" role="status"><p style={{ margin: 0 }}>this recommendation is gone. the requirement may have changed, or the past file was removed.</p></div>
        <a className="link small" href={`#/projects/${id}`}>back to the project</a>
      </div>
    );
  }
  const cls = shownClass(rec)!;

  return (
    <div className="page-wide">
      <header className="stack-2">
        <button className="small link-quiet" onClick={() => go({ name: 'project', id, requirementId: req.id })}>← <span className="as-is">{view.project.title}</span></button>
        <h1 className="display-m">side by side</h1>
        <div className="pill-row">
          <ClassPill cls={cls} />
          {rec.checkFirst && rec.approvalStatus !== 'rejected' && <CheckFirstPill />}
        </div>
      </header>

      <div className="compare as-is" role="table" aria-label="previous work, current requirement and transfer status">
        <div className="compare-row compare-head" role="row">
          <span role="columnheader" className="caption secondary">previous work</span>
          <span role="columnheader" className="caption secondary">current requirement</span>
          <span role="columnheader" className="caption secondary">transfer status</span>
        </div>
        <div className="compare-row compare-top" role="row">
          <div role="cell" className="stack-2">
            <p className="strong" style={{ margin: 0 }}>{rec.title}</p>
            {rec.source && (
              <p className="small secondary" style={{ margin: 0 }}>
                {rec.source.fileName}
                {rec.location ? `, ${rec.location}` : ''}
                {isSafeLink(rec.source.link) && (
                  <>
                    {' · '}
                    <a className="link" href={rec.source.link} target="_blank" rel="noreferrer">open original <ExternalLink size={12} /></a>
                  </>
                )}
              </p>
            )}
            {rec.evidenceExcerpt && <blockquote className="evidence small">{rec.evidenceExcerpt}</blockquote>}
          </div>
          <div role="cell" className="stack-2">
            <p className="strong" style={{ margin: 0 }}>{req.title}</p>
            {req.detail && <p className="small secondary" style={{ margin: 0 }}>{req.detail}</p>}
            {req.quote && <blockquote className="quote caption">“{req.quote}”</blockquote>}
          </div>
          <div role="cell" className="stack-2">
            <p className="small" style={{ margin: 0 }}>{rec.explanation}</p>
          </div>
        </div>
        {rec.transferMap.map((row, i) => (
          <div className="compare-row" role="row" key={i}>
            <span role="cell" className="small">{row.past}</span>
            <span role="cell" className="small">{row.current}</span>
            <span role="cell"><span className={`pill ${TRANSFER_CLASS[row.status]}`}>{TRANSFER_LABEL[row.status]}</span></span>
          </div>
        ))}
        {!rec.transferMap.length && (
          <div className="compare-row" role="row">
            <span role="cell" className="small secondary">no parts were mapped for this one.</span>
            <span role="cell" />
            <span role="cell" />
          </div>
        )}
      </div>

      <section className="stack-3 compare-checklist" aria-labelledby="remaining-title">
        <h2 className="title" id="remaining-title">remaining work</h2>
        <p className="small secondary" style={{ margin: 0 }}>tick steps off and make the list yours. compound points to your past work and what to check; it doesn't write your work.</p>
        <Checklist
          items={rec.remainingActions}
          disabled={saving}
          onChange={(items) => {
            setView({ ...view, recommendations: view.recommendations.map((r) => (r.id === rec.id ? { ...r, remainingActions: items } : r)) });
            void act(`/recommendations/${rec.id}/checklist`, { body: { items } });
          }}
        />
        {error && <p className="small error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
      </section>
    </div>
  );
}
