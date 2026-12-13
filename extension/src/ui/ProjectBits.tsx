// Small pieces shared by the projects page and the side panel's project view.
// Status colours always appear with their word; lime is kept for Reuse and the one main action.
import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { type ChecklistItem, type Classification, type Stage, type Totals, CLASS_LABEL, STEPS, barSegments, stepStates } from '../shared/projects';

export function ClassPill({ cls }: { cls: Classification }) {
  return <span className={`pill pill-cls-${cls}`}>{CLASS_LABEL[cls]}</span>;
}

export function CheckFirstPill() {
  return <span className="pill pill-review">check first</span>;
}

/** One bar split by count of requirements. It is not progress and not verified savings. */
export function CountBar({ totals, compact = false }: { totals: Totals; compact?: boolean }) {
  const segs = barSegments(totals);
  const total = segs.reduce((n, s) => n + s.count, 0);
  if (!total) return null;
  const label = segs.filter((s) => s.count).map((s) => `${s.count} ${CLASS_LABEL[s.key]}`).join(' · ');
  return (
    <div className="countbar-wrap">
      <div className="countbar" role="img" aria-label={`requirements by kind: ${label}`}>
        {segs.map((s) => (s.count ? <span key={s.key} className={`countbar-seg seg-${s.key}`} style={{ flexGrow: s.count }} /> : null))}
      </div>
      <div className="countbar-legend caption">
        {segs.map((s) => (
          <span key={s.key} className="legend-item">
            <span className={`legend-dot seg-${s.key}`} aria-hidden="true" />
            <span className="num">{s.count}</span> {CLASS_LABEL[s.key]}
          </span>
        ))}
      </div>
      {!compact && <p className="caption secondary" style={{ margin: 0 }}>counts requirements by kind. it is not progress and not verified savings.</p>}
    </div>
  );
}

/**
 * The analysis sequence (milestone 13). `stage` and the counts come from the server's responses.
 * `yourTurn` says the step at `stage` waits on the student (e.g. checking the requirements): it shows
 * no spinner, only what the student needs to do, so nothing looks stuck.
 */
export function AnalysisSteps({ stage, done, total, yourTurn }: { stage: Stage; done: number; total: number; yourTurn?: string }) {
  const states = stepStates(stage, Boolean(yourTurn));
  return (
    <ol className="steps" aria-label="analysis steps">
      {STEPS.map((s, i) => (
        <li key={s.stage} className={`step step-${states[i]}`} aria-current={states[i] === 'active' || states[i] === 'yours' ? 'step' : undefined}>
          <span className="step-icon" aria-hidden="true">
            {states[i] === 'done' ? <Check size={13} strokeWidth={2.75} /> : states[i] === 'active' ? <span className="spinner spinner-sm" /> : states[i] === 'yours' ? <span className="step-dot" /> : null}
          </span>
          <span className="step-label">{states[i] === 'yours' ? yourTurn : s.label}</span>
          {s.stage === 'evaluating' && states[i] === 'active' && total > 0 && (
            <span className="step-note num">{done} of {total} requirements</span>
          )}
          <span className="sr">{states[i] === 'done' ? ', done' : states[i] === 'active' ? ', in progress' : states[i] === 'yours' ? ', waiting for you' : ''}</span>
        </li>
      ))}
    </ol>
  );
}

/** The remaining-work checklist the student ticks and edits. Compound never writes the deliverable. */
export function Checklist({ items, onChange, disabled }: { items: ChecklistItem[]; onChange: (items: ChecklistItem[]) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const update = (id: string, patch: Partial<ChecklistItem>) => onChange(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    onChange([...items, { id: `s${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`, text, done: false }]);
    setDraft('');
  };
  return (
    <div className="checklist">
      <ul className="checklist-items">
        {items.map((it) => (
          <li key={it.id} className={it.done ? 'check-item check-done' : 'check-item'}>
            <input type="checkbox" checked={it.done} disabled={disabled} onChange={(e) => update(it.id, { done: e.target.checked })} aria-label={`done: ${it.text}`} />
            {editing === it.id ? (
              <EditLine
                text={it.text}
                onSave={(text) => {
                  setEditing(null);
                  if (text && text !== it.text) update(it.id, { text });
                }}
              />
            ) : (
              <button className="check-text" onClick={() => setEditing(it.id)} disabled={disabled} title="edit">{it.text}</button>
            )}
            <button className="icon-btn" aria-label={`remove: ${it.text}`} disabled={disabled} onClick={() => onChange(items.filter((x) => x.id !== it.id))}>
              <Trash2 size={14} />
            </button>
          </li>
        ))}
      </ul>
      <div className="check-add">
        <input
          className="field"
          placeholder="add a step"
          value={draft}
          maxLength={300}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
        />
        <button className="btn btn-secondary" onClick={add} disabled={disabled || !draft.trim()}>
          <Plus size={14} /> add
        </button>
      </div>
    </div>
  );
}

function EditLine({ text, onSave }: { text: string; onSave: (t: string) => void }) {
  const [v, setV] = useState(text);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <input
      ref={ref}
      className="field check-edit"
      value={v}
      maxLength={300}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onSave(v.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSave(v.trim());
        if (e.key === 'Escape') onSave(text);
      }}
    />
  );
}
