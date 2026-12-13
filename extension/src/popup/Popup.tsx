import { useEffect, useState } from 'react';
import { send } from '../shared/messages';
import { useCompoundState } from '../ui/useStorage';
import { Wordmark } from '../ui/Wordmark';

export function Popup() {
  const { auth, settings, loaded } = useCompoundState();
  const [busy, setBusy] = useState(false);

  // Quietly confirm the saved sign-in still works each time the popup opens.
  useEffect(() => {
    void send({ type: 'auth/check' });
  }, []);

  // The Google window takes focus and Chrome closes this popup; the service worker carries on.
  const connect = async () => {
    setBusy(true);
    try {
      await send({ type: 'auth/connect' });
    } finally {
      setBusy(false);
    }
  };

  const togglePause = () => send({ type: 'settings/setPaused', paused: !settings.paused });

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

      {(auth.status === 'needs_reconnect' || auth.status === 'missing_scope') && (
        <>
          <div className="popup-body" aria-live="polite">
            <span className="pill pill-review" style={{ alignSelf: 'flex-start' }}>Check first</span>
            <p className="title">{auth.status === 'missing_scope' ? 'Drive access is off' : 'Compound has stopped'}</p>
            <p className="secondary" style={{ margin: 0 }}>{auth.message}</p>
          </div>
          <button className="btn btn-primary btn-block" onClick={connect} disabled={busy}>
            Reconnect Google
          </button>
          {auth.email && <Account email={auth.email} />}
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
          <div className="popup-actions">
            <button className="btn btn-secondary btn-block" onClick={togglePause}>
              {settings.paused ? 'Resume' : 'Pause'}
            </button>
          </div>
          <Account email={auth.email} />
        </>
      )}
    </main>
  );
}

function Account({ email }: { email?: string }) {
  return (
    <div className="account">
      <span className="caption secondary">Signed in as</span>
      <span className="small strong email">{email ?? 'Unknown account'}</span>
    </div>
  );
}
