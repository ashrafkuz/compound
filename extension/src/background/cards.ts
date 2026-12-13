// Milestone 5: pushes the notification card to the tab showing the doc, and acts on its buttons.
// The server has already applied the milestone 6 rules (confidence, one per doc per hour, three a day)
// and marked the match shown; this only delivers it.
import { type CardRecord, isDocId, isMatchId, isSafeSourceLink, withCard } from '../shared/card';
import type { MatchView } from '../shared/docCheck';
import type { TabMessage } from '../shared/messages';
import { PENDING_BRIEF_PREFIX, SESSION_KEYS, readSettings } from '../shared/state';
import { api, logEvent } from './api';
import { readPageForBrief } from './docWatch';
import { readableTabs, sendToTab, tabsForKey } from './sites';
import { isPageKey } from '../shared/sites';

export type CardStatus = 'opened' | 'not_useful' | 'dismissed';

async function readCards(): Promise<Record<string, CardRecord>> {
  return ((await chrome.storage.session.get(SESSION_KEYS.cards))[SESSION_KEYS.cards] as Record<string, CardRecord> | undefined) ?? {};
}

export async function readCard(matchId: string): Promise<CardRecord | null> {
  if (!isMatchId(matchId)) return null;
  return (await readCards())[matchId] ?? null;
}

/** Finds the tab showing this doc or page, preferring the active one, and shows the card there. */
export async function pushCard(docId: string, match: MatchView): Promise<boolean> {
  if ((await readSettings()).paused) return false;
  const record: CardRecord = { matchId: match.id, docId, fileName: match.fileName, why: match.why, fileId: match.fileId, link: match.link, shownAt: Date.now() };
  await chrome.storage.session.set({ [SESSION_KEYS.cards]: withCard(await readCards(), record) });

  const tabs = await tabsForKey(docId);
  const message: TabMessage = { type: 'card/show', card: { matchId: record.matchId, docId, fileName: record.fileName, why: record.why } };
  for (const tab of tabs) {
    try {
      await sendToTab(tab.id!, message);
      return true;
    } catch {
      // That tab has no content script yet (still loading, or opened before install). Try the next.
    }
  }
  logEvent('card_failed', { reason: tabs.length ? 'no_content_script' : 'no_tab' });
  return false;
}

/** Records what the student did with a match. The server logs opened / not_useful / dismissed. */
export async function setMatchStatus(matchId: string, status: CardStatus): Promise<void> {
  if (!isMatchId(matchId)) return;
  await api('/matches/status', { body: { id: matchId, status } });
}

/** "open" on the card: the side panel is already opening (see index.ts); open the source next to the doc. */
export async function openFromCard(matchId: string, sourceTab: chrome.tabs.Tab | undefined): Promise<void> {
  const card = await readCard(matchId);
  if (!card) return;
  await chrome.storage.session.set({ [SESSION_KEYS.pinned]: { docId: card.docId, sourceFileId: card.fileId, matchId, at: Date.now() } });
  if (isSafeSourceLink(card.link)) {
    await chrome.tabs.create({ url: card.link, active: true, ...(sourceTab?.id !== undefined ? { openerTabId: sourceTab.id, index: (sourceTab.index ?? 0) + 1 } : {}) });
  }
  await setMatchStatus(matchId, 'opened');
}

/** Hides one card, or every card, on every tab Compound reads (pause, sign-out, delete, a verdict in the side panel). */
export async function hideCards(matchId?: string): Promise<void> {
  const tabs = await readableTabs();
  const message: TabMessage = { type: 'card/hide', matchId };
  await Promise.all(tabs.map((t) => (t.id === undefined ? undefined : chrome.tabs.sendMessage(t.id, message).catch(() => undefined))));
}

/** Milestone 11: offers "start a project from this brief?" on the brief's own tab. Same delivery as a match card. */
export async function pushBrief(docId: string, title: string): Promise<boolean> {
  if ((await readSettings()).paused) return false;
  const tabs = await tabsForKey(docId);
  const message: TabMessage = { type: 'brief/show', brief: { docId, title } };
  for (const tab of tabs) {
    try {
      await sendToTab(tab.id!, message);
      return true;
    } catch {
      // no content script in that tab yet
    }
  }
  logEvent('card_failed', { reason: tabs.length ? 'no_content_script' : 'no_tab', kind: 'brief' });
  return false;
}

/** "start a project" on the brief card: the projects page opens with this doc as the brief. */
export async function startFromBrief(docId: string, sourceTab: chrome.tabs.Tab | undefined): Promise<void> {
  if (!isDocId(docId)) return;
  if (isPageKey(docId)) {
    // A page brief (a Canvas assignment): its text is read now and handed to the projects page in
    // session storage, which is cleared when the browser closes. The projects page removes it once used.
    const page = await readPageForBrief(docId);
    if (!page) return;
    await chrome.storage.session.set({ [`${PENDING_BRIEF_PREFIX}${docId}`]: page });
  }
  const url = chrome.runtime.getURL(`projects.html#/projects/new?doc=${encodeURIComponent(docId)}`);
  await chrome.tabs.create({ url, active: true, ...(sourceTab?.id !== undefined ? { openerTabId: sourceTab.id, index: (sourceTab.index ?? 0) + 1 } : {}) });
}

/** "not a brief" or close on the brief card. The server keeps the answer, so the doc is never offered again. */
export async function setBriefStatus(docId: string, status: 'declined' | 'dismissed'): Promise<void> {
  if (!isDocId(docId)) return;
  await api('/briefs/status', { body: { docId, status } });
}
