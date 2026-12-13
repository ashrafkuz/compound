import { useEffect, useState } from 'react';
import { send } from '../shared/messages';
import { type IndexState, SESSION_KEYS } from '../shared/state';
import { Accounts } from '../ui/Accounts';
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
  const openSidePanel = async (view: 'doc' | 'settings' = 'doc') => {
    const win = await chrome.windows.getCurrent();
    if (win.id !== undefined) await chrome.sidePanel.open({ windowId: win.id });
    await chrome.storage.session.set({ [SESSION_KEYS.panelView]: view });
    window.close();
  };
  const openWelcome = () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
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
          <button className="link caption secondary" style={{ alignSelf: 'flex-start' }} onClick={openWelcome}>
            What Compound reads, and where it goes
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
            {!settings.paused && <IndexProgress index={index} />}
          </div>
          <div className="popup-actions">
            <button className="btn btn-secondary btn-block" onClick={togglePause}>
              {settings.paused ? 'Resume' : 'Pause'}
            </button>
            <span className="popup-links small">
              <button className="link" onClick={() => void openSidePanel('doc')}>Open side panel</button>
              <button className="link" onClick={() => void openSidePanel('settings')}>Settings</button>
            </span>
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
          <button className="link caption secondary" style={{ alignSelf: 'flex-start' }} onClick={openWelcome}>
            What Compound reads, and where it goes
          </button>
        </>
      )}
    </main>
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
  const share = index.total ? Math.max(0, index.total - index.queue.length) / index.total : 0;
  return (
    <div className="stack-2" style={{ marginTop: 4 }}>
      {index.status === 'indexing' && (
        <div className="progress" aria-hidden="true">
          <div className="progress-fill" style={{ width: `${Math.round(share * 100)}%` }} />
        </div>
      )}
      <p className="caption secondary num" style={{ margin: 0 }} aria-live="polite">
        {line}
      </p>
    </div>
  );
}
