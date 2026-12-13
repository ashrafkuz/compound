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
  /** Technical reason for the last needs_reconnect, shown small for debugging. No document text. */
  detail?: string;
  updatedAt: number;
}

export interface Settings {
  paused: boolean;
  /** Drive folder IDs whose contents Compound must never read. */
  excludedFolderIds: string[];
}

export type IndexStatus = 'idle' | 'listing' | 'indexing' | 'done' | 'budget' | 'error';

/** Bump when the server's index format changes and every file must be sent again. */
export const INDEX_VERSION = 2;

export interface IndexState {
  version?: number;
  status: IndexStatus;
  /** Indexable files after exclusions. */
  total: number;
  /** File IDs still to send, newest first. */
  queue: string[];
  /** fileId -> modifiedTime last processed (indexed, unchanged, empty, skipped or failed). */
  indexed: Record<string, string>;
  /** fileId -> modifiedTime seen in the latest listing, for files still in the queue. */
  pendingModified: Record<string, string>;
  failed: number;
  lastListedAt: number;
  /** Plain-language note for the popup. Never document text. */
  message?: string;
}

export const STORAGE_KEYS = {
  auth: 'auth',
  settings: 'settings',
  index: 'index',
} as const;

export const DEFAULT_AUTH: AuthState = { status: 'signed_out', updatedAt: 0 };
export const DEFAULT_SETTINGS: Settings = { paused: false, excludedFolderIds: [] };
export const DEFAULT_INDEX: IndexState = { version: INDEX_VERSION, status: 'idle', total: 0, queue: [], indexed: {}, pendingModified: {}, failed: 0, lastListedAt: 0 };

export async function readAuth(): Promise<AuthState> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.auth);
  return (got[STORAGE_KEYS.auth] as AuthState | undefined) ?? DEFAULT_AUTH;
}

export async function readSettings(): Promise<Settings> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.settings);
  return { ...DEFAULT_SETTINGS, ...(got[STORAGE_KEYS.settings] as Partial<Settings> | undefined) };
}

export async function readIndex(): Promise<IndexState> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.index);
  const saved = got[STORAGE_KEYS.index] as Partial<IndexState> | undefined;
  // An index built for an older server format starts over.
  if (!saved || saved.version !== INDEX_VERSION) return DEFAULT_INDEX;
  return { ...DEFAULT_INDEX, ...saved };
}

export async function writeIndex(next: IndexState): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.index]: next });
}
