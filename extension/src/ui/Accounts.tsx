import { useState } from 'react';
import type { LinkedAccount } from '../shared/state';

/** Linked Google accounts: reconnect, remove (with a confirm), add, sign out. Used by the popup and settings. */
export function Accounts(props: {
  accounts: LinkedAccount[];
  message?: string;
  busy: boolean;
  onAdd: () => void;
  onReconnect: (email: string) => void;
  onRemove: (sub: string) => void;
  onSignOut: () => void;
  bordered?: boolean;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <section className={props.bordered === false ? 'account account-plain' : 'account'} aria-label="Google accounts">
      <span className="label">Google accounts</span>
      <ul className="account-list">
        {props.accounts.map((a) => (
          <li key={a.sub} className="account-row">
            <span className="small strong email as-is">{a.email}</span>
            {confirming === a.sub ? (
              <span className="account-confirm caption">
                <span className="secondary">Remove its files from Compound?</span>
                <button className="link" onClick={() => { setConfirming(null); props.onRemove(a.sub); }} disabled={props.busy}>Remove</button>
                <button className="link" onClick={() => setConfirming(null)}>Keep</button>
              </span>
            ) : (
              <span className="account-actions caption">
                {a.needsReconnect && (
                  <button className="link" onClick={() => props.onReconnect(a.email)} disabled={props.busy}>Reconnect</button>
                )}
                <button className="link secondary" onClick={() => setConfirming(a.sub)} aria-label={`Remove ${a.email}`}>Remove</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {props.message && <p className="caption secondary" style={{ margin: 0 }} role="alert">{props.message}</p>}
      <button className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={props.onAdd} disabled={props.busy}>
        Add another Google account
      </button>
      <button className="link" style={{ alignSelf: 'flex-start', fontSize: 'var(--size-caption)' }} onClick={props.onSignOut}>
        Sign out
      </button>
    </section>
  );
}
