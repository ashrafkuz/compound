import { useCallback, useEffect, useState } from 'react';
import { api } from '../background/api';
import { type DocResult, type DocResults, type MatchView, resultLine } from '../shared/docCheck';
import { docIdFromUrl } from '../shared/googleDoc';
import { send } from '../shared/messages';
import { STORAGE_KEYS } from '../shared/state';
import { useCompoundState } from '../ui/useStorage';
import { Wordmark } from '../ui/Wordmark';

/** The doc in the active tab of this window, kept current as tabs change. */
function useActiveDoc(): string | null {
  const [docId, setDocId] = useState<string | null>(null);
  useEffect(() => {
    const read = async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      setDocId(tab?.url ? docIdFromUrl(tab.url) : null);
    };
    void read();
    const onActivated = () => void read();
    const onUpdated = (_id: number, change: { url?: string }) => {
      if (change.url) void read();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);
  return docId;
}

function useDocResult(docId: string | null): DocResult | undefined {
  const [results, setResults] = useState<DocResults>({});
  useEffect(() => {
    void chrome.storage.local.get(STORAGE_KEYS.docResults).then((got) => setResults((got[STORAGE_KEYS.docResults] as DocResults) ?? {}));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[STORAGE_KEYS.docResults]) setResults((changes[STORAGE_KEYS.docResults]!.newValue as DocResults) ?? {});
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  return docId ? results[docId] : undefined;
}

/** Matches the student hasn't turned away, newest first. */
export function visibleMatches(matches: MatchView[]): MatchView[] {
  return matches.filter((m) => m.status !== 'not_useful' && m.status !== 'dismissed');
}

export function SidePanel() {
  const { auth, settings, loaded } = useCompoundState();
  const docId = useActiveDoc();
  const result = useDocResult(docId);
  const [matches, setMatches] = useState<MatchView[]>([]);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connected = auth.status === 'connected';

  const load = useCallback(async () => {
    if (!docId || !connected) return setMatches([]);
    try {
      const r = await api<{ matches: MatchView[] }>(`/matches?docId=${encodeURIComponent(docId)}`);
      setMatches(r.matches);
      setError(null);
    } catch {
      setError('Could not reach Compound. It will try again.');
    }
  }, [docId, connected]);

  // Reload when the doc changes and after every new check of it.
  useEffect(() => {
    void load();
  }, [load, result?.checkedAt]);

  const shown = visibleMatches(matches);
  const latest = shown[0];

  // Record that the student has seen it (feeds the spec's usefulness numbers).
  useEffect(() => {
    if (latest?.status === 'new') void setStatus(latest.id, 'shown');
  }, [latest?.id, latest?.status]);

  async function setStatus(id: string, status: MatchView['status']) {
    setMatches((ms) => ms.map((m) => (m.id === id ? { ...m, status } : m)));
    await api('/matches/status', { body: { id, status } }).catch(() => undefined);
  }

  async function checkNow() {
    if (!docId) return;
    setChecking(true);
    try {
      const reply = await send({ type: 'doc/checkNow', docId });
      if (!reply.ok && reply.error) setError(reply.error);
    } finally {
      setChecking(false);
    }
  }

  if (!loaded) return <main className="panel" aria-busy="true" />;

  return (
    <main className="panel">
      <Wordmark width={88} />

      {!connected ? (
        <p className="secondary" style={{ margin: 0 }}>Connect Google from the Compound button in the toolbar to get started.</p>
      ) : !docId ? (
        <p className="secondary" style={{ margin: 0 }}>Open a Google Doc. Compound looks for past work that helps with it.</p>
      ) : (
        <>
          {latest ? (
            <MatchCard match={latest} onOpen={() => setStatus(latest.id, 'opened')} onNotUseful={() => setStatus(latest.id, 'not_useful')} />
          ) : (
            <p className="secondary" style={{ margin: 0 }} aria-live="polite">{resultLine(result, settings.paused)}</p>
          )}

          {latest && result?.status === 'not_readable' && <p className="small secondary" style={{ margin: 0 }}>{resultLine(result, settings.paused)}</p>}
          {error && <p className="small secondary" style={{ margin: 0 }} role="alert">{error}</p>}

          <div className="panel-section">
            <button className="btn btn-secondary btn-block" onClick={checkNow} disabled={checking || settings.paused}>
              {checking ? 'Checking' : 'Check this doc now'}
            </button>
            {result && <p className="caption secondary num" style={{ margin: 0 }}>Last checked {new Date(result.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>}
          </div>

          {shown.length > 1 && (
            <section className="panel-section" aria-label="Earlier finds">
              <span className="caption secondary">Earlier finds for this doc</span>
              <ul className="older">
                {shown.slice(1).map((m) => (
                  <li key={m.id} className="small">
                    <a className="link" href={m.link} target="_blank" rel="noreferrer" onClick={() => setStatus(m.id, 'opened')}>{m.fileName}</a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function MatchCard({ match, onOpen, onNotUseful }: { match: MatchView; onOpen: () => void; onNotUseful: () => void }) {
  return (
    <article className="match" aria-live="polite">
      <div className="match-row">
        <span className="caption secondary">From your past work</span>
        <p className="title match-file">{match.fileName}</p>
        {match.location && <span className="caption secondary">{match.location}</span>}
      </div>
      <p style={{ margin: 0 }}>{match.why}</p>
      <div className="match-row">
        <span className="pill pill-reuse">Reuse</span>
        <p className="small" style={{ margin: 0 }}>{match.whatTransfers}</p>
      </div>
      <div className="match-row">
        <span className="pill pill-adapt">Change</span>
        <p className="small" style={{ margin: 0 }}>{match.whatMustChange}</p>
      </div>
      <blockquote className="evidence small">{match.evidenceExcerpt}</blockquote>
      <div className="match-actions">
        <a className="btn btn-primary" href={match.link} target="_blank" rel="noreferrer" onClick={onOpen}>Open</a>
        <button className="link small secondary" onClick={onNotUseful}>Not useful</button>
      </div>
    </article>
  );
}
