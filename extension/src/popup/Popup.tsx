import { useEffect, useState } from 'react';
import { send } from '../shared/messages';
import type { IndexState, LinkedAccount } from '../shared/state';
import { useCompoundState } from '../ui/useStorage';
import { Wordmark } from '../ui/Wordmark';

export function Popup() {
  const { auth, settings, index, loaded } = useCompoundState();
  const [busy, setBusy] = useState(false);

  // Quietly confirm the saved sign-in still works each time the popup opens.
  useEffect(() => {
    void send({ type: 'auth/check' });
  }, []);

  // The Google window takes focus and Chrome closes this popup; the service worker carries on.
  const run = async (message: Parameters<typeof send>[0]) => {
    setBusy(true);
    try {
      await send(message);
    } finally {
      setBusy(false);
    }
  };
  const connect = () => run({ type: 'auth/connect' });
  const togglePause = () => send({ type: 'settings/setPaused', paused: !settings.paused });
  // Must run inside the click (a user gesture), so the window is read first and the panel opened directly.
  const openSidePanel = async () => {
    const win = await chrome.windows.getCurrent();
    if (win.id !== undefined) await chrome.sidePanel.open({ windowId: win.id });
    window.close();
  };

  if (!loaded) return <div className="popup" aria-busy="true" />;

  return (
    <main className="popup">
      <div className="popup-head">
        <Wordmark width={88} />
      </div>

      {auth.status === 'signed_out' && (
        <>
          <div className="popup-body">
            <h1 className="display-m">You've done part of this before.</h1>
            <p className="secondary" style={{ margin: 0 }}>
              Compound reads your Drive files and the doc you have open. Only you can see what it finds.
            </p>
            {auth.message && <p className="small secondary" style={{ margin: 0 }} role="alert">{auth.message}</p>}
          </div>
          <button className="btn btn-primary btn-block" onClick={connect} disabled={busy}>
            Connect Google
          </button>
        </>
      )}

      {auth.status === 'connecting' && (
        <div className="popup-body" aria-live="polite">
          <p className="title">Waiting for Google</p>
          <p className="secondary" style={{ margin: 0 }}>
            Finish signing in in the Google window. You can close this popup.
          </p>
        </div>
      )}

      {auth.status === 'needs_reconnect' && (
        <>
          <div className="popup-body" aria-live="polite">
            <span className="pill pill-review" style={{ alignSelf: 'flex-start' }}>Check first</span>
            <p className="title">Compound has stopped</p>
            <p className="secondary" style={{ margin: 0 }}>{auth.message}</p>
            {auth.detail && <p className="caption secondary" style={{ margin: 0, opacity: 0.7 }}>{auth.detail}</p>}
          </div>
          <button className="btn btn-primary btn-block" onClick={connect} disabled={busy}>
            Reconnect Google
          </button>
        </>
      )}

      {auth.status === 'connected' && (
        <>
          <div className="popup-body" aria-live="polite">
            <p className="title">{settings.paused ? 'Compound is paused' : 'Compound is on'}</p>
            <p className="secondary" style={{ margin: 0 }}>
              {settings.paused
                ? 'Nothing is being read. Resume when you want suggestions again.'
                : 'It works in the background while you write in Google Docs.'}
            </p>
          </div>
          {!settings.paused && <IndexProgress index={index} />}
          <div className="popup-actions">
            <button className="btn btn-secondary btn-block" onClick={togglePause}>
              {settings.paused ? 'Resume' : 'Pause'}
            </button>
            <button className="link" style={{ alignSelf: 'flex-start', fontSize: 'var(--size-small)' }} onClick={() => void openSidePanel()}>
              Open side panel
            </button>
          </div>
          <Accounts
            accounts={auth.accounts}
            message={auth.message}
            busy={busy}
            onAdd={() => run({ type: 'auth/addAccount' })}
            onReconnect={(email) => run({ type: 'auth/addAccount', loginHint: email })}
            onRemove={(sub) => run({ type: 'auth/removeAccount', sub })}
            onSignOut={() => run({ type: 'auth/signOut' })}
          />
        </>
      )}
    </main>
  );
}

function Accounts(props: {
  accounts: LinkedAccount[];
  message?: string;
  busy: boolean;
  onAdd: () => void;
  onReconnect: (email: string) => void;
  onRemove: (sub: string) => void;
  onSignOut: () => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <section className="account" aria-label="Google accounts">
      <span className="caption secondary">Google accounts</span>
      <ul className="account-list">
        {props.accounts.map((a) => (
          <li key={a.sub} className="account-row">
            <span className="small strong email">{a.email}</span>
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
                <button className="link secondary" onClick={() => setConfirming(a.sub)}>Remove</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {props.message && <p className="caption secondary" style={{ margin: 0 }} role="alert">{props.message}</p>}
      <button className="btn btn-secondary btn-block" onClick={props.onAdd} disabled={props.busy}>
        Add another Google account
      </button>
      <button className="link" style={{ alignSelf: 'flex-start', fontSize: 'var(--size-caption)' }} onClick={props.onSignOut}>
        Sign out
      </button>
    </section>
  );
}

/** One line about indexing. Plain words, numbers in tabular figures, no chart. */
export function indexLine(index: IndexState): string | null {
  const done = Math.max(0, index.total - index.queue.length);
  switch (index.status) {
    case 'idle':
      return null;
    case 'listing':
      return 'Looking through your Drive';
    case 'indexing':
      return `Indexed ${done} of ${index.total} files`;
    case 'done':
      return `Indexed ${index.total} of ${index.total} files. Checks for changes daily.`;
    case 'budget':
    case 'error':
      return index.message ?? 'Indexing stopped. It will try again.';
  }
}

function IndexProgress({ index }: { index: IndexState }) {
  const line = indexLine(index);
  if (!line) return null;
  return (
    <p className="small secondary num" style={{ margin: 0 }} aria-live="polite">
      {line}
    </p>
  );
}
