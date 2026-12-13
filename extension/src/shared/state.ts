// Shapes of what the extension keeps in chrome.storage.local.
// The service worker is the only writer; the popup and side panel read and subscribe.

export type AuthStatus =
  | 'signed_out' // never connected, or disconnected on purpose
  | 'connecting' // interactive Google sign-in is open
  | 'connected'
  | 'needs_reconnect' // token could not be refreshed (Testing-mode 7-day expiry, revoked access, signed out of Chrome)
  | 'missing_scope'; // the student signed in but unticked Drive access

export interface AuthState {
  status: AuthStatus;
  email?: string;
  /** Google account ID ("sub"). The backend will use this as the owner of every row. */
  googleUserId?: string;
  /** Plain-language reason shown under the Reconnect button. Never contains document text. */
  message?: string;
  updatedAt: number;
}

export interface Settings {
  paused: boolean;
}

export const STORAGE_KEYS = {
  auth: 'auth',
  settings: 'settings',
} as const;

export const DEFAULT_AUTH: AuthState = { status: 'signed_out', updatedAt: 0 };
export const DEFAULT_SETTINGS: Settings = { paused: false };

export async function readAuth(): Promise<AuthState> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.auth);
  return (got[STORAGE_KEYS.auth] as AuthState | undefined) ?? DEFAULT_AUTH;
}

export async function readSettings(): Promise<Settings> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.settings);
  return { ...DEFAULT_SETTINGS, ...(got[STORAGE_KEYS.settings] as Partial<Settings> | undefined) };
}
