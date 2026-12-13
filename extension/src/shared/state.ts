// Shapes of what the extension keeps in chrome.storage.local.
// The service worker is the only writer; the popup and side panel read and subscribe.

export type AuthStatus =
  | 'signed_out' // never connected, or signed out on purpose
  | 'connecting' // the Google sign-in window is open
  | 'connected'
  | 'needs_reconnect'; // the Compound session ended (signed out elsewhere, or the user was deleted)

export interface LinkedAccount {
  /** Google account ID. */
  sub: string;
  email: string;
  /** Google stopped honouring this account's grant (revoked, or the 7-day limit of a Testing-mode app). */
  needsReconnect?: boolean;
}

export interface AuthState {
  status: AuthStatus;
  /**
   * Compound session token from POST /auth/google. A per-user credential for Compound's own API,
   * not a Google token and not an API key. Google tokens stay on the server.
   */
  session?: string;
  /** Email of the Compound user (the first Google account linked). */
  email?: string;
  accounts: LinkedAccount[];
  /** Plain-language reason shown in the popup. Never contains document text. */
  message?: string;
  /** Technical detail shown small, for debugging. No document text. */
  detail?: string;
  updatedAt: number;
}

/** Mirrors the server's user settings (GET/POST /settings); the server is the source of truth. */
export interface Settings {
  paused: boolean;
  /** Only interrupt for very confident finds (0.92 instead of 0.8). */
  quietMode: boolean;
  /** Drive folder IDs whose contents Compound must never read. */
  excludedFolderIds: string[];
}

export type IndexStatus = 'idle' | 'listing' | 'indexing' | 'done' | 'budget' | 'error';

/** Bump when the server's index format changes and every file must be sent again. */
export const INDEX_VERSION = 3;

export interface IndexState {
  version?: number;
  status: IndexStatus;
  /** Indexable files after exclusions. */
  total: number;
  /** "account:fileId" keys still to send, newest first within each account. */
  queue: string[];
  /** "account:fileId" -> modifiedTime last processed (indexed, unchanged, empty, skipped or failed). */
  indexed: Record<string, string>;
  /** "account:fileId" -> modifiedTime seen in the latest listing, for files still in the queue. */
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
  /** docId -> outcome of the latest check (no document text). */
  docResults: 'docResults',
  /** Set once the "installed" event has been logged (it needs a session, so it waits for the first connect). */
  installedLogged: 'installedLogged',
} as const;

/** chrome.storage.session keys (cleared when the browser closes). */
export const SESSION_KEYS = {
  /** matchId -> what the background needs to act on a card's buttons. */
  cards: 'cards',
  /** After "open" on a card: the side panel keeps showing that doc's match while the source is in front. */
  pinned: 'pinnedDoc',
  /** Which side panel view to open on: 'doc' or 'settings'. */
  panelView: 'panelView',
} as const;

/** chrome.storage.session key prefix for a page brief's text on its way to the projects page. */
export const PENDING_BRIEF_PREFIX = 'pendingBrief:';

export const DEFAULT_AUTH: AuthState = { status: 'signed_out', accounts: [], updatedAt: 0 };
export const DEFAULT_SETTINGS: Settings = { paused: false, quietMode: false, excludedFolderIds: [] };
export const DEFAULT_INDEX: IndexState = { version: INDEX_VERSION, status: 'idle', total: 0, queue: [], indexed: {}, pendingModified: {}, failed: 0, lastListedAt: 0 };

export async function readAuth(): Promise<AuthState> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.auth);
  const saved = got[STORAGE_KEYS.auth] as Partial<AuthState> | undefined;
  // State from before multi-account sign-in has no session: start signed out. needs_reconnect has
  // lost its session on purpose and must survive a reload, so the reason is still shown.
  if (!saved || (saved.status === 'connected' && !saved.session)) return DEFAULT_AUTH;
  return { ...DEFAULT_AUTH, ...saved, accounts: saved.accounts ?? [] };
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

export async function writeAuth(next: Omit<AuthState, 'updatedAt'>): Promise<AuthState> {
  const state = { ...next, updatedAt: Date.now() };
  await chrome.storage.local.set({ [STORAGE_KEYS.auth]: state });
  return state;
}

/** Queue and index keys: one Drive file seen through one linked account. */
export const indexKey = (account: string, fileId: string) => `${account}:${fileId}`;
export function splitIndexKey(key: string): { account: string; fileId: string } {
  const i = key.indexOf(':');
  return { account: key.slice(0, i), fileId: key.slice(i + 1) };
}
