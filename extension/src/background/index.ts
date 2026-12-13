import type { Message, Reply } from '../shared/messages';
import { STORAGE_KEYS, readAuth, readSettings } from '../shared/state';
import { addAccount, check, connect, removeAccount, signOut } from './auth';
import { logEvent } from './api';
import { setToolbarIcon } from './icon';
import { INDEX_ALARM, requestRelist, resetIndex, runIndexTick, scheduleIndexing } from './indexer';

// The popup is the toolbar action; the side panel opens from the notification card and the popup.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);

async function syncIcon() {
  const { paused } = await readSettings();
  await setToolbarIcon(paused);
}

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
  if (alarm.name === INDEX_ALARM) void runIndexTick();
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
      }
      return { ok: true };
    }
    case 'auth/signOut':
      logEvent('signed_out');
      await signOut();
      await resetIndex();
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
      // Milestone 3 schedules the 2-minute / 5-minute doc checks from here.
      // Only the doc ID is known at this point; the text is fetched through the Docs/Drive API.
      void sender;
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
