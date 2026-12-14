import { isMatchId } from '../shared/card';
import type { Message, Reply } from '../shared/messages';
import { SESSION_KEYS, STORAGE_KEYS, readAuth, readSettings } from '../shared/state';
import { addAccount, check, connect, grantDraftAccess, removeAccount, signOut } from './auth';
import { api, logEvent } from './api';
import { hideCards, openFromCard, setBriefStatus, setMatchStatus, startFromBrief } from './cards';
import { setToolbarIcon } from './icon';
import { checkDoc, refreshActiveDoc, resetDocs, runDocTick, watchDocs } from './docWatch';
import { INDEX_ALARM, requestRelist, resetIndex, runIndexTick, scheduleIndexing } from './indexer';
import { pullSettings, updateSettings } from './settings';
import { addSite, injectIntoOpenTabs, removeSite, restoreSites, setBuiltIn, targetFor } from './sites';
import { BUILT_IN_SITES } from '../shared/sites';

/** Doc and page checks run on their own 30-second alarm, so a page is first checked about 30 seconds after it comes to the front. */
const DOC_ALARM = 'compound-docs';
function scheduleDocChecks() {
  chrome.alarms.create(DOC_ALARM, { periodInMinutes: 0.5, delayInMinutes: 0.5 });
}

// The popup is the toolbar action; the side panel opens from the notification card and the popup.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);

async function syncIcon() {
  const { paused } = await readSettings();
  await setToolbarIcon(paused);
}

watchDocs();
// A worker that wakes without onInstalled/onStartup (an update of an old install) still gets the alarm.
void chrome.alarms.get(DOC_ALARM).then((a) => a ?? scheduleDocChecks());

chrome.runtime.onInstalled.addListener((details) => {
  void syncIcon();
  void check();
  scheduleIndexing();
  scheduleDocChecks();
  void restoreSites().then(injectIntoOpenTabs);
  // Milestone 9: the first-run page, once, right after install (not on updates).
  if (details.reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});
chrome.runtime.onStartup.addListener(() => {
  void syncIcon();
  void check();
  scheduleIndexing();
  scheduleDocChecks();
  void restoreSites();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === INDEX_ALARM) void runIndexTick();
  else if (alarm.name === DOC_ALARM) void runDocTick();
});

/** "installed" needs a session to be logged, so it is sent once, after the first successful connect. */
async function logInstalledOnce(): Promise<void> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.installedLogged);
  if (got[STORAGE_KEYS.installedLogged]) return;
  await chrome.storage.local.set({ [STORAGE_KEYS.installedLogged]: true });
  logEvent('installed', { version: chrome.runtime.getManifest().version });
}

/** Everything this browser holds about the student. Used after DELETE /me and by tests of it. */
async function clearLocalState(): Promise<void> {
  await chrome.storage.local.clear();
  await chrome.storage.session.clear();
  await setToolbarIcon(false);
}

/** Card and brief messages come only from the top frame of a tab Compound reads (a doc or an enabled site). */
const fromReadableTab = async (sender: chrome.runtime.MessageSender) => sender.id === chrome.runtime.id && sender.frameId === 0 && Boolean(await targetFor(sender.tab?.url));

async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<Reply> {
  // The cards' messages come only from the content script on a doc or page Compound reads.
  if ((message.type.startsWith('card/') || message.type.startsWith('brief/')) && !(await fromReadableTab(sender))) return { ok: false, error: 'Unknown message' };
  switch (message.type) {
    case 'auth/connect': {
      const state = await connect();
      if (state.status === 'connected') {
        await logInstalledOnce();
        logEvent('connected', { accounts: state.accounts.length });
        await pullSettings();
        scheduleIndexing();
        await requestRelist();
      }
      return { ok: true };
    }
    case 'auth/grantDraftAccess': {
      // Only Compound's own pages (the projects page) may open this permission window.
      if (!sender.url?.startsWith(chrome.runtime.getURL(''))) return { ok: false, error: 'Unknown message' };
      try {
        await grantDraftAccess(message.account, message.email);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    }
    case 'auth/addAccount': {
      const before = (await readAuth()).accounts.length;
      const state = await addAccount(message.loginHint);
      if (state.status === 'connected') {
        if (state.accounts.length > before) logEvent('account_added', { accounts: state.accounts.length });
        await requestRelist();
      }
      return { ok: true };
    }
    case 'auth/removeAccount': {
      const state = await removeAccount(message.sub);
      if (state.status === 'connected') {
        logEvent('account_removed', { accounts: state.accounts.length });
        await requestRelist();
      } else {
        await resetIndex();
        await resetDocs();
      }
      return { ok: true };
    }
    case 'auth/signOut':
      logEvent('signed_out');
      await hideCards();
      await signOut();
      await resetIndex();
      await resetDocs();
      return { ok: true };
    case 'auth/check':
      await check();
      return { ok: true };
    case 'settings/setPaused': {
      // The server logs paused / resumed. Local first, so Pause takes effect even offline.
      await updateSettings({ paused: message.paused }).catch(() => undefined);
      if (message.paused) await hideCards();
      else void runIndexTick();
      return { ok: true };
    }
    case 'settings/setQuietMode':
      await updateSettings({ quietMode: message.quietMode });
      return { ok: true };
    case 'settings/setExcludedFolders': {
      // A relist follows: files now inside an excluded folder are pruned on the server (planSync's toPrune).
      const ids = message.folderIds.filter((x) => typeof x === 'string' && /^[\w-]{1,128}$/.test(x));
      await updateSettings({ excludedFolderIds: ids });
      await requestRelist();
      void runIndexTick();
      return { ok: true };
    }
    case 'data/deleteAll': {
      // Milestone 8: the server deletes the user and everything under it, then this browser forgets too.
      await hideCards();
      await api('/me', { method: 'DELETE' });
      await clearLocalState();
      return { ok: true };
    }
    case 'doc/active':
      // The content script saw a doc come to the front. Timing is worked out from the focused tab,
      // so a doc in a background tab is never treated as active. Only the doc ID is known here.
      await refreshActiveDoc();
      return { ok: true };
    case 'doc/checkNow':
      // From the side panel's button: check now, whatever the timer says. Pause still wins.
      if (!/^[\w-]{20,}$/.test(message.docId)) return { ok: false, error: 'Not a doc or page Compound reads.' };
      if ((await readSettings()).paused) return { ok: false, error: 'Compound is paused.' };
      await checkDoc(message.docId, true);
      return { ok: true };
    case 'sites/add':
      return addSite(message.origin);
    case 'sites/remove':
      await removeSite(message.origin);
      return { ok: true };
    case 'sites/setBuiltIn':
      if (!BUILT_IN_SITES.some((s) => s.id === message.site)) return { ok: false, error: 'Unknown site.' };
      await setBuiltIn(message.site, message.enabled);
      if (!message.enabled) await hideCards();
      await refreshActiveDoc();
      return { ok: true };
    case 'card/open':
      await openFromCard(message.matchId, sender.tab);
      return { ok: true };
    case 'card/notUseful':
      await setMatchStatus(message.matchId, 'not_useful');
      return { ok: true };
    case 'card/dismiss':
      await setMatchStatus(message.matchId, 'dismissed');
      return { ok: true };
    case 'brief/start':
      await startFromBrief(message.docId, sender.tab);
      return { ok: true };
    case 'brief/decline':
      await setBriefStatus(message.docId, 'declined');
      return { ok: true };
    case 'brief/dismiss':
      await setBriefStatus(message.docId, 'dismissed');
      return { ok: true };
    case 'panel/setMatchStatus':
      if (!['opened', 'not_useful', 'dismissed'].includes(message.status)) return { ok: false, error: 'Unknown status.' };
      await setMatchStatus(message.matchId, message.status);
      if (message.status !== 'opened') await hideCards(message.matchId);
      return { ok: true };
    default:
      return { ok: false, error: 'Unknown message' };
  }
}

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
  // chrome.sidePanel.open only works during a user gesture. The click on the card's "open" button
  // carries one into this listener, but it is lost at the first await, so the panel is opened here,
  // synchronously, before anything else. Only for a real card in a Docs tab of this extension.
  if (message?.type === 'card/open' && isMatchId(message.matchId) && sender.tab?.windowId !== undefined && sender.id === chrome.runtime.id) {
    chrome.sidePanel.open({ windowId: sender.tab.windowId }).catch(() => undefined);
    void chrome.storage.session.set({ [SESSION_KEYS.panelView]: 'doc' });
  }
  handle(message, sender)
    .then(sendResponse)
    .catch((e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  return true; // keep the channel open for the async reply
});
