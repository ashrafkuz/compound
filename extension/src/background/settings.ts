// Settings live on the server (GET/POST /settings, milestone 6) and are mirrored in chrome.storage.local,
// which the popup and side panel read. Local is written first so the UI reacts at once.
import { DEFAULT_SETTINGS, STORAGE_KEYS, type Settings, readSettings } from '../shared/state';
import { api } from './api';
import { setToolbarIcon } from './icon';

export async function writeLocal(next: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
  await setToolbarIcon(next.paused);
}

/** Changes settings locally and on the server. Returns the settings now in force. */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await readSettings()), ...patch };
  await writeLocal(next);
  const r = await api<{ settings: Settings }>('/settings', { body: patch });
  const merged = { ...DEFAULT_SETTINGS, ...r.settings };
  await writeLocal(merged);
  return merged;
}

/** After sign-in or on startup: the server's settings win (they follow the student across browsers). */
export async function pullSettings(): Promise<Settings | null> {
  try {
    const r = await api<{ settings: Settings }>('/settings');
    const merged = { ...DEFAULT_SETTINGS, ...r.settings };
    await writeLocal(merged);
    return merged;
  } catch {
    return null; // offline or signed out: keep the local copy
  }
}

/** Mirrors settings that arrived with another reply (GET /me). */
export async function mirrorSettings(server: Partial<Settings> | undefined): Promise<void> {
  if (server && typeof server === 'object') await writeLocal({ ...DEFAULT_SETTINGS, ...server });
}
