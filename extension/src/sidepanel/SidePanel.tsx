// The side panel: the doc view (milestone 7), the project view (milestones 15 and 18) and settings
// (milestone 8) in one place, so everything a
// student controls sits next to what Compound found. The popup links straight to either view.
import { useEffect, useState } from 'react';
import { SESSION_KEYS } from '../shared/state';
import { useCompoundState } from '../ui/useStorage';
import { Wordmark } from '../ui/Wordmark';
import { DocView } from './DocView';
import { ProjectView } from './ProjectView';
import { SettingsView } from './SettingsView';

export { visibleMatches } from './panelState';

type View = 'doc' | 'project' | 'settings';
const VIEWS: View[] = ['doc', 'project', 'settings'];

/** The view the popup or the card asked for (session storage), and the student's own choice after that. */
function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>('doc');
  useEffect(() => {
    void chrome.storage.session.get(SESSION_KEYS.panelView).then((got) => {
      const v = got[SESSION_KEYS.panelView];
      if (v === 'settings' || v === 'project') setView(v);
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const v = changes[SESSION_KEYS.panelView]?.newValue;
      if (area === 'session' && VIEWS.includes(v as View)) setView(v as View);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  const choose = (v: View) => {
    setView(v);
    void chrome.storage.session.set({ [SESSION_KEYS.panelView]: v });
  };
  return [view, choose];
}

export function SidePanel() {
  const state = useCompoundState();
  const [view, setView] = useView();
  const connected = state.auth.status === 'connected';

  return (
    <main className="panel">
      <header className="panel-head">
        <Wordmark width={88} />
        {connected && (
          <nav className="tabs" aria-label="Side panel views">
            <button className={view === 'doc' ? 'tab tab-on' : 'tab'} aria-current={view === 'doc' ? 'page' : undefined} onClick={() => setView('doc')}>
              This page
            </button>
            <button className={view === 'project' ? 'tab tab-on' : 'tab'} aria-current={view === 'project' ? 'page' : undefined} onClick={() => setView('project')}>
              Project
            </button>
            <button className={view === 'settings' ? 'tab tab-on' : 'tab'} aria-current={view === 'settings' ? 'page' : undefined} onClick={() => setView('settings')}>
              Settings
            </button>
          </nav>
        )}
      </header>
      {view === 'settings' && connected ? (
        <SettingsView {...state} />
      ) : view === 'project' && connected ? (
        <ProjectView auth={state.auth} />
      ) : (
        <DocView {...state} onOpenSettings={() => setView('settings')} onOpenProject={() => setView('project')} />
      )}
    </main>
  );
}
