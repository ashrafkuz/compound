import { useEffect, useState } from 'react';
import { type AuthState, type IndexState, type Settings, DEFAULT_AUTH, DEFAULT_INDEX, DEFAULT_SETTINGS, STORAGE_KEYS, readAuth, readIndex, readSettings } from '../shared/state';

/** Live view of auth and settings. The service worker writes; this re-renders on every change. */
export function useCompoundState(): { auth: AuthState; settings: Settings; index: IndexState; loaded: boolean } {
  const [auth, setAuth] = useState<AuthState>(DEFAULT_AUTH);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [index, setIndex] = useState<IndexState>(DEFAULT_INDEX);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([readAuth(), readSettings(), readIndex()]).then(([a, s, i]) => {
      if (!live) return;
      setAuth(a);
      setSettings(s);
      setIndex(i);
      setLoaded(true);
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (changes[STORAGE_KEYS.auth]) setAuth((changes[STORAGE_KEYS.auth]!.newValue as AuthState) ?? DEFAULT_AUTH);
      if (changes[STORAGE_KEYS.index]) setIndex({ ...DEFAULT_INDEX, ...(changes[STORAGE_KEYS.index]!.newValue as IndexState) });
      if (changes[STORAGE_KEYS.settings]) setSettings({ ...DEFAULT_SETTINGS, ...(changes[STORAGE_KEYS.settings]!.newValue as Settings) });
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      live = false;
      chrome.storage.onChanged.removeListener(onChange);
    };
  }, []);

  return { auth, settings, index, loaded };
}
