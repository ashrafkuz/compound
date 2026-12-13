// Milestone 8: settings, inside the side panel. Pause, quiet mode, excluded folders, linked accounts,
// and deleting everything. Every change is saved on the server (POST /settings) and mirrored locally.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../background/api';
import { send } from '../shared/messages';
import type { AuthState, IndexState, LinkedAccount, Settings } from '../shared/state';
import { Accounts } from '../ui/Accounts';
import { Switch } from '../ui/Switch';
import { BUILT_IN_SITES, DEFAULT_SITE_SETTINGS, SITES_KEY, type SiteSettings } from '../shared/sites';
import { DELETE_WORD, type Folder, deleteConfirmed, folderRows } from './panelState';

export function SettingsView(props: { auth: AuthState; settings: Settings; index: IndexState; loaded: boolean }) {
  const { auth, settings } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (message: Parameters<typeof send>[0]) => {
    setBusy(true);
    setError(null);
    try {
      const reply = await send(message);
      if (!reply.ok) setError(reply.error ?? 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view">
      <section className="panel-section settings-group" aria-labelledby="s-reading">
        <h2 className="caption secondary section-title" id="s-reading">Reading</h2>
        <Switch
          id="pause"
          label="Pause Compound"
          description="Nothing is read or checked while paused."
          checked={settings.paused}
          onChange={(paused) => run({ type: 'settings/setPaused', paused })}
          disabled={busy}
        />
        <Switch
          id="quiet"
          label="Quiet mode"
          description="Only interrupt for finds Compound is very sure about."
          checked={settings.quietMode}
          onChange={(quietMode) => run({ type: 'settings/setQuietMode', quietMode })}
          disabled={busy}
        />
      </section>

      <Sites busy={busy} run={run} />

      <ExcludedFolders accounts={auth.accounts} excluded={settings.excludedFolderIds} onSave={(folderIds) => run({ type: 'settings/setExcludedFolders', folderIds })} busy={busy} />

      <Accounts
        accounts={auth.accounts}
        message={auth.message}
        busy={busy}
        onAdd={() => run({ type: 'auth/addAccount' })}
        onReconnect={(email) => run({ type: 'auth/addAccount', loginHint: email })}
        onRemove={(sub) => run({ type: 'auth/removeAccount', sub })}
        onSignOut={() => run({ type: 'auth/signOut' })}
      />

      <DeleteAll onDelete={() => run({ type: 'data/deleteAll' })} busy={busy} />

      {error && <p className="small" role="alert" style={{ margin: 0 }}>{error}</p>}
      <button className="link caption secondary" style={{ alignSelf: 'flex-start' }} onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') })}>
        What Compound reads, and where it goes
      </button>
    </div>
  );
}

/** Where Compound reads: each built-in site can be turned off, and sites added from the side panel removed. */
function Sites(props: { busy: boolean; run: (m: Parameters<typeof send>[0]) => Promise<void> }) {
  const [sites, setSites] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  useEffect(() => {
    const read = () => void chrome.storage.local.get(SITES_KEY).then((got) => setSites((got[SITES_KEY] as SiteSettings | undefined) ?? DEFAULT_SITE_SETTINGS));
    read();
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[SITES_KEY]) read();
    };
    chrome.storage.onChanged.addListener(on);
    return () => chrome.storage.onChanged.removeListener(on);
  }, []);
  return (
    <section className="panel-section settings-group" aria-labelledby="s-sites">
      <h2 className="caption secondary section-title" id="s-sites">Sites</h2>
      {BUILT_IN_SITES.map((site) => (
        <Switch
          key={site.id}
          id={`site-${site.id}`}
          label={site.label}
          description={site.note}
          checked={!sites.disabled.includes(site.id)}
          onChange={(enabled) => props.run({ type: 'sites/setBuiltIn', site: site.id, enabled })}
          disabled={props.busy}
        />
      ))}
      {sites.custom.map((origin) => (
        <div className="panel-row" key={origin}>
          <span className="small">{origin.replace(/^https:\/\//, '')}</span>
          <button className="link small secondary" onClick={() => props.run({ type: 'sites/remove', origin })} disabled={props.busy}>Stop reading</button>
        </div>
      ))}
      <p className="caption secondary" style={{ margin: 0 }}>To add another site, open it and choose "Read this site too" in the side panel. The Word desktop app can't be read, only Word on the web.</p>
    </section>
  );
}

/** Lists Drive folders per linked account (GET /drive/folders), as a tree with a search box. */
function ExcludedFolders(props: { accounts: LinkedAccount[]; excluded: string[]; onSave: (ids: string[]) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<string>(props.accounts[0]?.sub ?? '');
  const [folders, setFolders] = useState<Record<string, Folder[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Set<string>>(new Set(props.excluded));

  const load = async (sub: string) => {
    setAccount(sub);
    if (folders[sub]) return;
    setLoading(true);
    setError(null);
    try {
      const r = await api<{ folders: Folder[] }>(`/drive/folders?account=${encodeURIComponent(sub)}`);
      setFolders((f) => ({ ...f, [sub]: r.folders }));
    } catch {
      setError('Could not list your folders. Try again in a moment.');
    } finally {
      setLoading(false);
    }
  };

  const start = () => {
    setDraft(new Set(props.excluded));
    setOpen(true);
    if (account) void load(account);
  };

  const rows = useMemo(() => folderRows(folders[account] ?? [], draft, query), [folders, account, draft, query]);
  const changed = draft.size !== props.excluded.length || props.excluded.some((id) => !draft.has(id));
  const toggle = (id: string) =>
    setDraft((d) => {
      const next = new Set(d);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className="panel-section" aria-labelledby="s-folders">
      <h2 className="caption secondary section-title" id="s-folders">Excluded folders</h2>
      <p className="small secondary" style={{ margin: 0 }}>
        {props.excluded.length === 0
          ? 'Compound reads every supported file in your Drive. Exclude folders it should never read.'
          : `${props.excluded.length} ${props.excluded.length === 1 ? 'folder is' : 'folders are'} excluded. Files inside are never read, and anything already read is removed.`}
      </p>
      {!open ? (
        <button className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={start} disabled={!props.accounts.length}>Choose folders</button>
      ) : (
        <div className="picker">
          {props.accounts.length > 1 && (
            <label className="caption secondary picker-account">
              Account
              <select className="field" value={account} onChange={(e) => void load(e.target.value)}>
                {props.accounts.map((a) => <option key={a.sub} value={a.sub}>{a.email}</option>)}
              </select>
            </label>
          )}
          <input className="field" type="search" placeholder="Search folders" aria-label="Search folders" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="folder-list" role="group" aria-label="Folders" aria-busy={loading}>
            {loading && <p className="small secondary" style={{ margin: 0 }}>Listing your folders</p>}
            {error && <p className="small" role="alert" style={{ margin: 0 }}>{error}</p>}
            {!loading && !error && rows.length === 0 && <p className="small secondary" style={{ margin: 0 }}>{query ? 'No folder matches.' : 'No folders in this Drive.'}</p>}
            {rows.map((r) => (
              <label key={r.id} className="folder-row small" style={{ paddingLeft: query ? 0 : r.depth * 16 }} title={r.path}>
                <input type="checkbox" checked={r.checked || r.inherited} disabled={r.inherited} onChange={() => toggle(r.id)} />
                <span className="folder-name as-is">{query ? r.path : r.name}</span>
                {r.inherited && <span className="caption secondary">(inside an excluded folder)</span>}
              </label>
            ))}
          </div>
          <div className="panel-row">
            <button
              className="btn btn-secondary"
              disabled={!changed || props.busy}
              onClick={() => {
                props.onSave([...draft]);
                setOpen(false);
              }}
            >
              Save
            </button>
            <button className="link small secondary" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** DELETE /me after typing the word, then this browser forgets everything too. */
function DeleteAll(props: { onDelete: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  return (
    <section className="panel-section danger-zone" aria-labelledby="s-delete">
      <h2 className="caption secondary section-title" id="s-delete">Delete all data</h2>
      <p className="small secondary" style={{ margin: 0 }}>
        Removes everything Compound stored about you: indexed files, finds, settings, linked accounts and logs. Google access is revoked. This can't be undone.
      </p>
      {!open ? (
        <button className="btn btn-danger btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}>Delete all data</button>
      ) : (
        <form
          className="picker"
          onSubmit={(e) => {
            e.preventDefault();
            if (deleteConfirmed(typed)) props.onDelete();
          }}
        >
          <label className="small" htmlFor="delete-confirm">Type "{DELETE_WORD}" to confirm</label>
          <input id="delete-confirm" className="field" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          <div className="panel-row">
            <button className="btn btn-danger" type="submit" disabled={!deleteConfirmed(typed) || props.busy}>Delete everything</button>
            <button className="link small secondary" type="button" onClick={() => { setOpen(false); setTyped(''); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
