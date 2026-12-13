// Milestone 3: notice which Google Doc is in front of the student, and ask the server to check it
// after two minutes, then every five while it stays in front. Only the doc ID is used (from the tab
// URL); no page text and no keystrokes. The server reads the doc through Drive.
import { type ActiveDoc, type CheckResponse, type DocResults, dueForCheck, withResult } from '../shared/docCheck';
import { docIdFromUrl } from '../shared/googleDoc';
import { STORAGE_KEYS, readAuth, readSettings } from '../shared/state';
import { API_URL, ApiError, api } from './api';
import { markAccountReconnect } from './auth';
import { pushBrief, pushCard } from './cards';
import { pullSettings } from './settings';

// Session storage: cleared when the browser closes, never synced.
const ACTIVE_KEY = 'activeDoc';
const CHECKED_KEY = 'docCheckedAt';

const inFlight = new Set<string>();

async function readActive(): Promise<ActiveDoc | null> {
  return ((await chrome.storage.session.get(ACTIVE_KEY))[ACTIVE_KEY] as ActiveDoc | undefined) ?? null;
}

async function readCheckedAt(): Promise<Record<string, number>> {
  return ((await chrome.storage.session.get(CHECKED_KEY))[CHECKED_KEY] as Record<string, number> | undefined) ?? {};
}

export async function readDocResults(): Promise<DocResults> {
  return ((await chrome.storage.local.get(STORAGE_KEYS.docResults))[STORAGE_KEYS.docResults] as DocResults | undefined) ?? {};
}

/** Works out which doc, if any, is the active tab of the focused window, and records since when. */
export async function refreshActiveDoc(): Promise<void> {
  let next: { docId: string; tabId: number } | null = null;
  try {
    const win = await chrome.windows.getLastFocused();
    if (win.focused && win.id !== undefined) {
      const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
      const docId = tab?.url ? docIdFromUrl(tab.url) : null;
      if (docId && tab?.id !== undefined) next = { docId, tabId: tab.id };
    }
  } catch {
    next = null; // no window
  }
  const current = await readActive();
  if (current && next && current.docId === next.docId && current.tabId === next.tabId) return;
  await chrome.storage.session.set({ [ACTIVE_KEY]: next ? { ...next, since: Date.now() } : null });
}

export function watchDocs(): void {
  const refresh = () => void refreshActiveDoc();
  chrome.tabs.onActivated.addListener(refresh);
  chrome.tabs.onUpdated.addListener((_id, change) => {
    if (change.url || change.status === 'complete') refresh();
  });
  chrome.tabs.onRemoved.addListener(refresh);
  chrome.windows.onFocusChanged.addListener(refresh);
}

async function canCheck(): Promise<boolean> {
  const [auth, settings] = await Promise.all([readAuth(), readSettings()]);
  return Boolean(API_URL) && auth.status === 'connected' && Boolean(auth.session) && !settings.paused;
}

/** Called from the one-minute alarm. Checks the doc in front if it is due. */
export async function runDocTick(now = Date.now()): Promise<void> {
  await refreshActiveDoc();
  const active = await readActive();
  if (!active || !dueForCheck(now, active, (await readCheckedAt())[active.docId])) return;
  await checkDoc(active.docId);
}

/**
 * Asks the server to check one doc and stores the outcome for the side panel. Respects Pause.
 * When the server says the match may interrupt (milestone 6), the card goes to the doc's tab (milestone 5).
 */
export async function checkDoc(docId: string, manual = false): Promise<void> {
  if (inFlight.has(docId) || !(await canCheck())) return;
  inFlight.add(docId);
  const checkedAt = Date.now();
  // Mark first, so a slow or failing check is not retried on every tick.
  await chrome.storage.session.set({ [CHECKED_KEY]: { ...(await readCheckedAt()), [docId]: checkedAt } });
  let result: Parameters<typeof withResult>[2];
  try {
    const r = await api<CheckResponse>('/check', { body: { docId, manual } });
    result = { checkedAt, status: r.status, message: r.status === 'budget' ? r.reason : undefined };
    if (r.status === 'match' && r.notify) await pushCard(docId, r.match);
    if (r.status === 'brief' && r.brief.offer) await pushBrief(docId, r.brief.title ?? '');
    if (r.status === 'paused') await pullSettings(); // paused from another browser
  } catch (e) {
    if (e instanceof ApiError && e.code === 'account_reconnect' && e.account) await markAccountReconnect(e.account);
    result = { checkedAt, status: 'error', message: e instanceof ApiError && e.status === 400 ? e.message : undefined };
  } finally {
    inFlight.delete(docId);
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.docResults]: withResult(await readDocResults(), docId, result) });
}

/** Forget everything about checked docs (sign-out, delete). */
export async function resetDocs(): Promise<void> {
  await chrome.storage.session.remove([ACTIVE_KEY, CHECKED_KEY]);
  await chrome.storage.local.remove(STORAGE_KEYS.docResults);
}
