/** An on/off control. A button with role="switch", so Space and Enter toggle it and screen readers say its state. */
export function Switch(props: { checked: boolean; onChange: (next: boolean) => void; label: string; description?: string; disabled?: boolean; id: string }) {
  return (
    <div className="switch-row">
      <div className="switch-text">
        <label className="strong small" htmlFor={props.id}>{props.label}</label>
        {props.description && <span className="caption secondary" id={`${props.id}-desc`}>{props.description}</span>}
      </div>
      <button
        id={props.id}
        type="button"
        role="switch"
        className="switch"
        aria-checked={props.checked}
        aria-describedby={props.description ? `${props.id}-desc` : undefined}
        disabled={props.disabled}
        onClick={() => props.onChange(!props.checked)}
      >
        <span className="switch-knob" aria-hidden="true" />
      </button>
    </div>
  );
}
