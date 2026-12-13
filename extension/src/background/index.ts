import type { Message, Reply } from '../shared/messages';
import { STORAGE_KEYS, readSettings } from '../shared/state';
import { check, connect, disconnect } from './auth';
import { setToolbarIcon } from './icon';

// The popup is the toolbar action; the side panel opens from the notification card and the popup.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);

async function syncIcon() {
  const { paused } = await readSettings();
  await setToolbarIcon(paused);
}

chrome.runtime.onInstalled.addListener(() => {
  void syncIcon();
  void check();
});
chrome.runtime.onStartup.addListener(() => {
  void syncIcon();
  void check();
});

async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<Reply> {
  switch (message.type) {
    case 'auth/connect':
      await connect();
      return { ok: true };
    case 'auth/check':
      await check();
      return { ok: true };
    case 'auth/disconnect':
      await disconnect();
      return { ok: true };
    case 'settings/setPaused': {
      const settings = await readSettings();
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: { ...settings, paused: message.paused } });
      await setToolbarIcon(message.paused);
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
