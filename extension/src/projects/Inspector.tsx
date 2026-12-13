// Milestone 16: the requirement inspector. Everything shown comes from the stored recommendation;
// the evidence is a real passage of the stored file, and every estimate is labelled as one.
import { Columns3, ExternalLink, Undo2 } from 'lucide-react';
import { type Recommendation, type Requirement, APPROVAL_LABEL, CHECK_LABEL, CHECK_NAMES, CHECK_RESULT_LABEL, ORIGIN_LABEL, formatMinutes, isSafeLink, shownClass } from '../shared/projects';
import { CheckFirstPill, Checklist, ClassPill } from '../ui/ProjectBits';

export function Inspector(props: {
  requirement: Requirement;
  rec: Recommendation | undefined;
  saving: boolean;
  onDecision: (d: 'accept' | 'reject' | 'undo') => void;
  onChecklist: (items: Recommendation['remainingActions']) => void;
  onAnalyse: () => void;
  onCompare: () => void;
}) {
  const { requirement: req, rec, saving } = props;
  const cls = shownClass(rec);
  return (
    <article className="inspector" aria-labelledby="inspector-title">
      <header className="inspector-head">
        <span className="label">requirement · {ORIGIN_LABEL[req.origin]}</span>
        <h2 className="title as-is" id="inspector-title" style={{ fontSize: 22 }}>{req.title}</h2>
        {req.detail && <p className="small secondary as-is" style={{ margin: 0 }}>{req.detail}</p>}
        {req.quote && (
          <details className="brief-quote">
            <summary><span className="disclose">in the brief</span></summary>
            <blockquote className="quote small as-is">{req.quote}</blockquote>
          </details>
        )}
      </header>

      {!rec && (
        <div className="state" role="status">
          <div className="stack-2">
            <p style={{ margin: 0 }}>not analysed yet.</p>
            <div><button className="btn btn-secondary" onClick={props.onAnalyse} disabled={saving}>look for past work for this</button></div>
          </div>
        </div>
      )}

      {rec && rec.classification === 'new' && (
        <>
          <div className="pill-row"><ClassPill cls="new" /></div>
          <p className="as-is" style={{ margin: 0 }}>{rec.explanation}</p>
          <Section title="what's still yours to do">
            <Checklist items={rec.remainingActions} onChange={props.onChecklist} disabled={saving} />
          </Section>
          <p className="caption tertiary" style={{ margin: 0 }}>no past work was forced to fit. compound gives references and checks; it never writes your work.</p>
        </>
      )}

      {rec && rec.classification !== 'new' && cls && (
        <>
          <div className="pill-row">
            <ClassPill cls={cls} />
            {rec.checkFirst && rec.approvalStatus !== 'rejected' && <CheckFirstPill />}
            <span className="caption tertiary">{APPROVAL_LABEL[rec.approvalStatus]}</span>
          </div>

          <div className="decision-row">
            {rec.approvalStatus === 'pending' ? (
              <>
                <button className="btn btn-primary" onClick={() => props.onDecision('accept')} disabled={saving}>use this</button>
                <button className="btn btn-ghost" onClick={() => props.onDecision('reject')} disabled={saving}>not a fit</button>
              </>
            ) : (
              <>
                <span className="small">{rec.approvalStatus === 'accepted' ? "you're using this." : 'marked not a fit. it counts as new work.'}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => props.onDecision('undo')} disabled={saving}>
                  <Undo2 size={13} /> undo
                </button>
              </>
            )}
          </div>

          <div className="asset-card">
            <div className="asset">
              <p className="strong as-is" style={{ margin: 0 }}>{rec.title}</p>
              {rec.source && (
                <p className="small secondary as-is" style={{ margin: 0 }}>
                  {rec.source.fileName}
                  {rec.location ? `, ${rec.location}` : ''}
                </p>
              )}
            </div>
            <div className="panel-row">
              {rec.source && isSafeLink(rec.source.link) && (
                <a className="btn btn-secondary btn-sm" href={rec.source.link} target="_blank" rel="noreferrer">
                  <ExternalLink size={13} /> open original
                </a>
              )}
              <button className="btn btn-secondary btn-sm" onClick={props.onCompare}>
                <Columns3 size={13} /> side by side
              </button>
            </div>
          </div>

          <Section title="why it's useful"><p className="as-is" style={{ margin: 0 }}>{rec.explanation}</p></Section>
          {rec.whatDone && <Section title="what you've already done"><p className="as-is" style={{ margin: 0 }}>{rec.whatDone}</p></Section>}

          {rec.evidenceExcerpt && (
            <figure className="evidence-wrap">
              <blockquote className="evidence small as-is">{rec.evidenceExcerpt}</blockquote>
              <figcaption className="caption tertiary">from <span className="as-is">{rec.source?.fileName}{rec.location ? `, ${rec.location}` : ''}</span></figcaption>
            </figure>
          )}

          <div className="two-col">
            <Section title="what transfers"><List items={rec.transferable} /></Section>
            <Section title="what doesn't"><List items={rec.doesNotTransfer} empty="nothing noted." /></Section>
          </div>
          {rec.adaptations.length > 0 && <Section title="changes needed"><List items={rec.adaptations} /></Section>}

          <Section title="what's still yours to do">
            <Checklist items={rec.remainingActions} onChange={props.onChecklist} disabled={saving} />
          </Section>

          <details className="insp-more">
          <summary><span className="disclose">checks, caveats and the effort estimate</span></summary>
          <div className="insp-more-body">
          <Section title="before you rely on it">
            <ul className="notes">
              {rec.freshnessNote && <li><span className={rec.freshnessStatus === 'dated' ? 'pill pill-review' : 'pill pill-quiet'}>{rec.freshnessStatus === 'dated' ? 'may be out of date' : rec.freshnessStatus === 'current' ? 'recent' : 'date unknown'}</span> <span className="small as-is">{rec.freshnessNote}</span></li>}
              <li>
                <span className={rec.permissionStatus === 'ok' ? 'pill pill-quiet' : 'pill pill-review'}>{rec.permissionStatus === 'ok' ? 'reuse looks fine' : 'check permission'}</span>{' '}
                <span className={rec.permissionNote ? 'small as-is' : 'small'}>{rec.permissionNote ?? 'it is your own work. follow your course rules on reusing it.'}</span>
              </li>
              {rec.learningRisk !== 'low' && <li><span className="pill pill-review">learning risk: {rec.learningRisk}</span> <span className="small">reusing this may skip something the project wants you to show.</span></li>}
              {rec.limitations && <li><span className="small as-is">{rec.limitations}</span></li>}
            </ul>
          </Section>

          {rec.checks && (
            <Section title="six checks">
              <ul className="checks">
                {CHECK_NAMES.map((n) => (
                  <li key={n} className="check-row">
                    <span className={`check-result result-${rec.checks![n].result}`}>{CHECK_RESULT_LABEL[rec.checks![n].result]}</span>
                    <span className="small strong">{CHECK_LABEL[n]}</span>
                    <span className="small secondary as-is">{rec.checks![n].note}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="estimated effort avoided">
            <p style={{ margin: 0 }}>
              <span className="strong num">about {formatMinutes(rec.effort.net)}</span> <span className="small secondary">(an estimate)</span>
            </p>
            <p className="caption secondary num" style={{ margin: 0 }}>
              from scratch {formatMinutes(rec.effort.baseline)} · finding it {formatMinutes(rec.effort.retrieval)} · adapting {formatMinutes(rec.effort.adaptation)} · checking {formatMinutes(rec.effort.verification)}.{' '}
              {rec.approvalStatus === 'accepted' ? 'counted in the project total.' : 'counted only if you use this.'}
            </p>
          </Section>
          </div>
          </details>
        </>
      )}
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="insp-section">
      <h3 className="section-title">{title}</h3>
      {children}
    </section>
  );
}

function List({ items, empty }: { items: string[]; empty?: string }) {
  if (!items.length) return <p className="small secondary" style={{ margin: 0 }}>{empty ?? 'nothing noted.'}</p>;
  return (
    <ul className="bullets small as-is">
      {items.map((x) => <li key={x}>{x}</li>)}
    </ul>
  );
}
