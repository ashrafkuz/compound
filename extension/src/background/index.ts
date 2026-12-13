import type { Message, Reply } from '../shared/messages';
import { STORAGE_KEYS, readAuth, readSettings } from '../shared/state';
import { addAccount, check, connect, removeAccount, signOut } from './auth';
import { logEvent } from './api';
import { setToolbarIcon } from './icon';
import { checkDoc, refreshActiveDoc, resetDocs, runDocTick, watchDocs } from './docWatch';
import { INDEX_ALARM, requestRelist, resetIndex, runIndexTick, scheduleIndexing } from './indexer';

// The popup is the toolbar action; the side panel opens from the notification card and the popup.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);

async function syncIcon() {
  const { paused } = await readSettings();
  await setToolbarIcon(paused);
}

watchDocs();

chrome.runtime.onInstalled.addListener(() => {
  void syncIcon();
  void check();
  scheduleIndexing();
});
chrome.runtime.onStartup.addListener(() => {
  void syncIcon();
  void check();
  scheduleIndexing();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== INDEX_ALARM) return;
  void runIndexTick();
  void runDocTick();
});

async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<Reply> {
  switch (message.type) {
    case 'auth/connect': {
      const state = await connect();
      if (state.status === 'connected') {
        logEvent('connected', { accounts: state.accounts.length });
        scheduleIndexing();
        await requestRelist();
      }
      return { ok: true };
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
      await signOut();
      await resetIndex();
      await resetDocs();
      return { ok: true };
    case 'auth/check':
      await check();
      return { ok: true };
    case 'settings/setPaused': {
      const settings = await readSettings();
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: { ...settings, paused: message.paused } });
      await setToolbarIcon(message.paused);
      logEvent(message.paused ? 'paused' : 'resumed');
      if (!message.paused) void runIndexTick();
      return { ok: true };
    }
    case 'settings/setExcludedFolders': {
      const settings = await readSettings();
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: { ...settings, excludedFolderIds: message.folderIds } });
      await requestRelist();
      return { ok: true };
    }
    case 'doc/active':
      // The content script saw a doc come to the front. Timing is worked out from the focused tab,
      // so a doc in a background tab is never treated as active. Only the doc ID is known here.
      void sender;
      await refreshActiveDoc();
      return { ok: true };
    case 'doc/checkNow':
      // From the side panel's button: check now, whatever the timer says. Pause still wins.
      if (!/^[\w-]{20,}$/.test(message.docId)) return { ok: false, error: 'Not a Google Doc.' };
      if ((await readSettings()).paused) return { ok: false, error: 'Compound is paused.' };
      await checkDoc(message.docId);
      return { ok: true };
    default:
      return { ok: false, error: 'Unknown message' };
  }
}

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
  handle(message, sender)
    .then(sendResponse)
    .catch((e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  return true; // keep the channel open for the async reply
});
