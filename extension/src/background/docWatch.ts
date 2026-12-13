// Milestone 3: notice which doc or page is in front of the student, and ask the server to check it
// after 30 seconds, then every two minutes while it stays in front (the server stays quiet unless 75
// new words were written). A Google Doc or Slides deck is named by its file ID and read by the server
// through Drive. A page on another site (Canvas, Word on the web, Notion, Overleaf, an added site) is
// named by a hash of its address; its visible text is asked from the page at check time and sent once.
// Nothing is read while paused, and keystrokes are never seen.
import { type ActiveDoc, type CheckResponse, type DocResults, dueForCheck, withResult } from '../shared/docCheck';
import { STORAGE_KEYS, readAuth, readSettings } from '../shared/state';
import { API_URL, ApiError, api } from './api';
import { markAccountReconnect } from './auth';
import { pushBrief, pushCard } from './cards';
import type { PageRead } from '../shared/messages';
import { MAX_PAGE_CHARS, isPageKey, pageAddress } from '../shared/sites';
import { sendToTab, tabsForKey, targetFor } from './sites';
import { pullSettings } from './settings';

// Session storage: cleared when the browser closes, never synced.
const ACTIVE_KEY = 'activeDoc';
const CHECKED_KEY = 'docCheckedAt';

const inFlight = new Set<string>();
const PAGE_UNREADABLE = "Compound couldn't read this page. Reload it, wait for it to load, and try again.";

async function readActive(): Promise<ActiveDoc | null> {
  return ((await chrome.storage.session.get(ACTIVE_KEY))[ACTIVE_KEY] as ActiveDoc | undefined) ?? null;
}

async function readCheckedAt(): Promise<Record<string, number>> {
  return ((await chrome.storage.session.get(CHECKED_KEY))[CHECKED_KEY] as Record<string, number> | undefined) ?? {};
}

export async function readDocResults(): Promise<DocResults> {
  return ((await chrome.storage.local.get(STORAGE_KEYS.docResults))[STORAGE_KEYS.docResults] as DocResults | undefined) ?? {};
}

/** Works out which doc or page, if any, is the active tab of the focused window, and records since when. */
export async function refreshActiveDoc(): Promise<void> {
  let next: { docId: string; tabId: number; briefHint?: boolean } | null = null;
  try {
    const win = await chrome.windows.getLastFocused();
    if (win.focused && win.id !== undefined) {
      const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
      const target = await targetFor(tab?.url);
      if (target && tab?.id !== undefined) next = { docId: target.key, tabId: tab.id, ...(target.site.kind === 'page' && target.site.briefHint ? { briefHint: true } : {}) };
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

/** Asks the tab for its page text. Only the frame holding the main text answers. */
async function readPage(tabId: number): Promise<PageRead | null> {
  try {
    const r = await sendToTab<PageRead>(tabId, { type: 'page/read' });
    return r?.ok ? r : null;
  } catch {
    return null; // no page script there (still loading, or opened before install)
  }
}

/** The request for a page check: its text from the tab, or null when it can't be read now. */
async function pageRequest(key: string, manual: boolean): Promise<Record<string, unknown> | 'unreadable'> {
  const [tab] = await tabsForKey(key);
  if (tab?.id === undefined || !tab.url) return 'unreadable';
  const target = await targetFor(tab.url);
  const read = await readPage(tab.id);
  if (!target || !read || !read.text) return 'unreadable';
  return {
    pageKey: key,
    url: pageAddress(tab.url) ?? undefined,
    // The page script's title drops the site name; Word's editor frame has no useful title, so the tab's is used there.
    title: (target.site.kind === 'page' && target.site.site === 'word' ? tab.title || read.title : read.title || tab.title || '').slice(0, 200),
    text: read.text.slice(0, MAX_PAGE_CHARS),
    manual,
    briefHint: target.site.kind === 'page' && target.site.briefHint,
  };
}

/**
 * Asks the server to check one doc or page and stores the outcome for the side panel. Respects Pause.
 * When the server says the match may interrupt (milestone 6), the card goes to that tab (milestone 5).
 */
export async function checkDoc(docId: string, manual = false): Promise<void> {
  if (inFlight.has(docId) || !(await canCheck())) return;
  inFlight.add(docId);
  const checkedAt = Date.now();
  // Mark first, so a slow or failing check is not retried on every tick.
  await chrome.storage.session.set({ [CHECKED_KEY]: { ...(await readCheckedAt()), [docId]: checkedAt } });
  let result: Parameters<typeof withResult>[2];
  try {
    let r: CheckResponse;
    if (isPageKey(docId)) {
      const body = await pageRequest(docId, manual);
      r = body === 'unreadable' ? { status: 'not_readable' } : await api<CheckResponse>('/check-page', { body });
    } else {
      r = await api<CheckResponse>('/check', { body: { docId, manual } });
    }
    result = { checkedAt, status: r.status, message: r.status === 'budget' ? r.reason : r.status === 'not_readable' && isPageKey(docId) ? PAGE_UNREADABLE : undefined };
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

/** Reads a page's text for "start a project" on its brief card. Null when it can't be read now. */
export async function readPageForBrief(key: string): Promise<{ title: string; text: string } | null> {
  const body = await pageRequest(key, true);
  return body === 'unreadable' ? null : { title: String(body.title), text: String(body.text) };
}

/** Forget everything about checked docs (sign-out, delete). */
export async function resetDocs(): Promise<void> {
  await chrome.storage.session.remove([ACTIVE_KEY, CHECKED_KEY]);
  await chrome.storage.local.remove(STORAGE_KEYS.docResults);
}
