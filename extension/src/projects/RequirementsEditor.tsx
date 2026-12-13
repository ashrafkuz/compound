// Milestone 12: the student edits, adds and deletes requirements before (and after) analysis.
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { type Requirement, ORIGIN_LABEL } from '../shared/projects';

export function RequirementsEditor(props: {
  requirements: Requirement[];
  disabled: boolean;
  onSave: (id: string, patch: { title?: string; detail?: string }) => void;
  onDelete: (id: string) => void;
  onAdd: (r: { title: string; detail: string }) => Promise<boolean>;
}) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  return (
    <div className="req-editor">
      <ol className="req-edit-list">
        {props.requirements.map((r) => (
          <RequirementRow key={r.id} r={r} disabled={props.disabled} onSave={(p) => props.onSave(r.id, p)} onDelete={() => props.onDelete(r.id)} />
        ))}
      </ol>
      <div className="req-add">
        <p className="label">add a requirement</p>
        <input className="field" placeholder="name, e.g. market sizing" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} disabled={props.disabled} />
        <input className="field" placeholder="what exactly is needed (optional)" maxLength={600} value={detail} onChange={(e) => setDetail(e.target.value)} disabled={props.disabled} />
        <div>
          <button
            className="btn btn-secondary"
            disabled={props.disabled || !title.trim()}
            onClick={async () => {
              if (await props.onAdd({ title: title.trim(), detail: detail.trim() })) {
                setTitle('');
                setDetail('');
              }
            }}
          >
            <Plus size={14} /> add
          </button>
        </div>
      </div>
    </div>
  );
}

function RequirementRow({ r, disabled, onSave, onDelete }: { r: Requirement; disabled: boolean; onSave: (p: { title?: string; detail?: string }) => void; onDelete: () => void }) {
  const [title, setTitle] = useState(r.title);
  const [detail, setDetail] = useState(r.detail);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    setTitle(r.title);
    setDetail(r.detail);
  }, [r.title, r.detail]);
  const save = () => {
    const patch: { title?: string; detail?: string } = {};
    if (title.trim() && title.trim() !== r.title) patch.title = title.trim();
    if (detail.trim() !== r.detail) patch.detail = detail.trim();
    if (Object.keys(patch).length) onSave(patch);
    else setTitle(r.title);
  };
  return (
    <li className="req-edit">
      <div className="req-edit-head">
        <input className="field field-title" aria-label="requirement name" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={save} disabled={disabled} />
        {confirm ? (
          <div className="req-confirm">
            <button className="btn btn-danger btn-sm" onClick={onDelete} disabled={disabled}>delete</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>keep</button>
          </div>
        ) : (
          <button className="icon-btn req-delete" aria-label={`delete ${r.title}`} onClick={() => setConfirm(true)} disabled={disabled}>
            <Trash2 size={15} />
          </button>
        )}
      </div>
      <details className="req-more">
        <summary>
          <span className="disclose">details</span>
          <span className="caption tertiary">{ORIGIN_LABEL[r.origin]}</span>
        </summary>
        <div className="req-more-body">
          <textarea className="field area" aria-label="requirement detail" rows={2} maxLength={600} value={detail} onChange={(e) => setDetail(e.target.value)} onBlur={save} disabled={disabled} placeholder="what exactly is needed" />
          {r.quote && <blockquote className="quote small as-is">{r.quote}</blockquote>}
        </div>
      </details>
    </li>
  );
}
