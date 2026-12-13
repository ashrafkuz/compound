// Milestone 7: what Compound found for the doc in front, with the evidence and the history of earlier finds.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../background/api';
import type { DocResult, DocResults, MatchView } from '../shared/docCheck';
import { DEFAULT_SITE_SETTINGS, SITES_KEY, type SiteSettings, builtInSite, isPageKey, originOf, pageKey, siteFor } from '../shared/sites';
import { send } from '../shared/messages';
import { type AuthState, type IndexState, SESSION_KEYS, STORAGE_KEYS, type Settings } from '../shared/state';
import { type Pinned, type PanelState, STATE_COPY, STATUS_LABEL, panelDoc, panelState, visibleMatches } from './panelState';

/** The active tab of this window: its key when Compound reads it (Drive file ID or page key), and its https origin. */
export function useActiveTab(): { key: string | null; origin: string | null } {
  const [tab, setTab] = useState<{ key: string | null; origin: string | null }>({ key: null, origin: null });
  useEffect(() => {
    const read = async () => {
      const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
      const url = t?.url ?? '';
      const sites = ((await chrome.storage.local.get(SITES_KEY))[SITES_KEY] as SiteSettings | undefined) ?? DEFAULT_SITE_SETTINGS;
      const site = siteFor(url, sites);
      const key = !site ? null : site.kind === 'doc' ? site.fileId : await pageKey(url);
      setTab({ key, origin: originOf(url) });
    };
    void read();
    const onActivated = () => void read();
    const onUpdated = (_id: number, change: { url?: string }) => {
      if (change.url) void read();
    };
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[SITES_KEY]) void read();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.storage.onChanged.addListener(onStorage);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.storage.onChanged.removeListener(onStorage);
    };
  }, []);
  return tab;
}

/**
 * "Read this site": Chrome's own prompt asks the student to allow the site (it must run inside the
 * click), then the background registers the page script there.
 */
async function addThisSite(origin: string): Promise<string | null> {
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
  if (!granted) return 'Compound can only read the site if you allow it.';
  const reply = await send({ type: 'sites/add', origin });
  return reply.ok ? null : (reply.error ?? 'That did not work. Try again.');
}

function useSession<T>(key: string): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    void chrome.storage.session.get(key).then((got) => setValue((got[key] as T) ?? null));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes[key]) setValue((changes[key]!.newValue as T) ?? null);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [key]);
  return value;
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

export function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });

/** Opens projects.html at a hash route in a new tab (milestones 11 to 19). */
export function openProjectsPage(path: string): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`projects.html#${path}`) });
}

export function DocView(props: { auth: AuthState; settings: Settings; index: IndexState; loaded: boolean; onOpenSettings: () => void; onOpenProject?: () => void }) {
  const { auth, settings, loaded } = props;
  const activeTab = useActiveTab();
  const pinned = useSession<Pinned>(SESSION_KEYS.pinned);
  const docId = panelDoc(activeTab.key, pinned, Date.now());
  const isPage = isPageKey(docId);
  // An https page Compound doesn't read yet (not a built-in site, not added): offer to read it.
  const canAdd = !docId && activeTab.origin !== null && !builtInSite(`${activeTab.origin}/`) && !pinned;
  const result = useDocResult(docId);
  const online = useOnline();
  const [matches, setMatches] = useState<MatchView[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [busy, setBusy] = useState(false);
  const connected = auth.status === 'connected';

  const load = useCallback(async () => {
    if (!docId || !connected) return;
    try {
      const r = await api<{ matches: MatchView[] }>(`/matches?docId=${encodeURIComponent(docId)}`);
      setMatches(r.matches);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoadedFor(docId);
    }
  }, [docId, connected]);

  // Reload when the doc changes, after every new check of it, and when the network comes back.
  useEffect(() => {
    void load();
  }, [load, result?.checkedAt, online]);
  useEffect(() => {
    setCollapsed(false);
    setNote(null);
  }, [docId]);

  const shown = docId === loadedFor ? visibleMatches(matches) : [];
  const latest = shown[0];
  const state: PanelState = panelState({
    loaded,
    auth: auth.status,
    online,
    paused: settings.paused,
    docId,
    result,
    matchesLoading: Boolean(docId && connected && loadedFor !== docId),
    loadError,
    latest,
  });

  async function setStatus(id: string, status: 'opened' | 'not_useful' | 'dismissed') {
    setMatches((ms) => ms.map((m) => (m.id === id ? { ...m, status } : m)));
    await send({ type: 'panel/setMatchStatus', matchId: id, status });
  }

  async function checkNow() {
    if (!docId) return;
    setChecking(true);
    setNote(null);
    try {
      const reply = await send({ type: 'doc/checkNow', docId });
      if (!reply.ok && reply.error) setNote(reply.error);
    } finally {
      setChecking(false);
    }
  }

  const run = async (message: Parameters<typeof send>[0]) => {
    setBusy(true);
    try {
      await send(message);
    } finally {
      setBusy(false);
    }
  };

  const history = docId === loadedFor ? matches.filter((m) => m.id !== latest?.id) : [];

  return (
    <div className="view" aria-busy={state === 'loading'}>
      {state === 'match' && latest ? (
        <MatchCard
          match={latest}
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
          onOpen={() => setStatus(latest.id, 'opened')}
          onNotNow={() => setStatus(latest.id, 'dismissed')}
          onNotUseful={() => setStatus(latest.id, 'not_useful')}
        />
      ) : (
        <StateMessage state={state} message={state === 'budget' || (state === 'not_readable' && isPage) ? result?.message : undefined} />
      )}

      {state === 'signed_out' && (
        <button className="btn btn-primary btn-block" onClick={() => run({ type: 'auth/connect' })} disabled={busy}>Connect Google</button>
      )}
      {state === 'reconnect' && (
        <button className="btn btn-primary btn-block" onClick={() => run({ type: 'auth/connect' })} disabled={busy}>Reconnect Google</button>
      )}
      {state === 'paused' && (
        <button className="btn btn-primary btn-block" onClick={() => run({ type: 'settings/setPaused', paused: false })} disabled={busy}>Resume</button>
      )}
      {state === 'brief' && docId && (
        <button className="btn btn-primary btn-block" onClick={() => openProjectsPage(`/projects/new?doc=${encodeURIComponent(docId)}`)}>Start a project from this brief</button>
      )}
      {state === 'approved' && props.onOpenProject && (
        <button className="btn btn-secondary btn-block" onClick={props.onOpenProject}>See the project</button>
      )}
      {state === 'not_readable' && (
        <button className="btn btn-secondary btn-block" onClick={props.onOpenSettings}>Add a Google account</button>
      )}

      {connected && docId && state !== 'paused' && state !== 'offline' && (
        <div className="check-row-meta">
          <button className="btn btn-secondary btn-sm" onClick={checkNow} disabled={checking}>
            {checking ? <span className="spinner spinner-sm" aria-hidden="true" /> : null}
            {checking ? 'Checking' : isPage ? 'Check this page now' : 'Check this doc now'}
          </button>
          {state === 'match' && (
            <button className="btn btn-ghost btn-sm" onClick={() => run({ type: 'settings/setPaused', paused: true })} disabled={busy}>Pause</button>
          )}
          {result && <span className="caption tertiary num">Last checked {time(result.checkedAt)}</span>}
        </div>
      )}
      {connected && canAdd && activeTab.origin && state === 'no_doc' && (
        <div className="panel-row">
          <button
            className="link small secondary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void addThisSite(activeTab.origin!).then((error) => {
                setNote(error);
                setBusy(false);
              });
            }}
          >
            Read this site too ({activeTab.origin.replace(/^https:\/\//, '')})
          </button>
        </div>
      )}
      {note && <p className="small secondary" style={{ margin: 0 }} role="alert">{note}</p>}

      {connected && history.length > 0 && (
        <section className="panel-section" aria-labelledby="history-title">
          <h2 className="caption secondary section-title" id="history-title">Earlier suggestions for this doc</h2>
          <ul className="history">
            {history.map((m) => (
              <li key={m.id} className="history-row">
                <a className="link small as-is" href={m.link} target="_blank" rel="noreferrer" onClick={() => void setStatus(m.id, 'opened')}>{m.fileName}</a>
                <span className="caption tertiary num">{day(m.createdAt)} · {STATUS_LABEL[m.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function StateMessage({ state, message }: { state: Exclude<PanelState, 'match'> | 'match'; message?: string }) {
  if (state === 'match') return null;
  const alert = state === 'error' || state === 'offline' || state === 'reconnect';
  return (
    <div className="state" role={alert ? 'alert' : 'status'}>
      {state === 'loading' ? <span className="spinner" aria-hidden="true" /> : null}
      <p style={{ margin: 0 }} className={state === 'nothing' || state === 'loading' ? 'secondary' : undefined}>{message ?? STATE_COPY[state]}</p>
    </div>
  );
}

function MatchCard(props: { match: MatchView; collapsed: boolean; onToggle: () => void; onOpen: () => void; onNotNow: () => void; onNotUseful: () => void }) {
  const { match, collapsed } = props;
  return (
    <article className={collapsed ? 'match collapsed' : 'match'} aria-labelledby="match-file">
      <div className="match-top">
        <div>
          <span className="match-kicker">You've done part of this before</span>
          <p className="title match-file as-is" id="match-file">{match.fileName}</p>
        </div>
        <button className="icon-btn" onClick={props.onToggle} aria-expanded={!collapsed} aria-controls="match-details" aria-label={collapsed ? 'Expand' : 'Collapse'}>
          <svg className="collapse-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m18 15-6-6-6 6" />
          </svg>
        </button>
      </div>
      <p className="as-is" style={{ margin: 0 }}>{match.why}</p>
      {!collapsed && (
        <div id="match-details" className="match-details">
          <div className="match-facts">
            <div className="fact">
              <p className="label">What carries over</p>
              <p className="small as-is" style={{ margin: 0 }}>{match.whatTransfers}</p>
            </div>
            <div className="fact">
              <p className="label">What to change</p>
              <p className="small as-is" style={{ margin: 0 }}>{match.whatMustChange}</p>
            </div>
          </div>
          <figure className="evidence-wrap">
            <blockquote className="evidence small as-is">{match.evidenceExcerpt}</blockquote>
            <figcaption className="caption tertiary as-is">{match.location ? `${match.fileName}, ${match.location}` : match.fileName}</figcaption>
          </figure>
        </div>
      )}
      <div className="match-actions">
        <a className="btn btn-primary btn-block" href={match.link} target="_blank" rel="noreferrer" onClick={props.onOpen}>Open the original</a>
        <button className="btn btn-ghost btn-sm" onClick={props.onNotNow}>Not now</button>
        <button className="btn btn-ghost btn-sm" onClick={props.onNotUseful}>Not useful</button>
      </div>
    </article>
  );
}
