// Messages sent to the service worker. Every handler replies with { ok, error? }.
export type Message =
  | { type: 'auth/connect' }
  | { type: 'auth/addAccount'; loginHint?: string }
  | { type: 'auth/removeAccount'; sub: string }
  | { type: 'auth/signOut' }
  | { type: 'auth/check' }
  | { type: 'settings/setPaused'; paused: boolean }
  | { type: 'settings/setExcludedFolders'; folderIds: string[] }
  | { type: 'doc/active'; docId: string }
  | { type: 'doc/checkNow'; docId: string };

export interface Reply {
  ok: boolean;
  error?: string;
}

export function send(message: Message): Promise<Reply> {
  return chrome.runtime.sendMessage(message);
}
