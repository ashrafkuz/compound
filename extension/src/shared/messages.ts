// Messages sent to the service worker. Every handler replies with { ok, error? }.
export type Message =
  | { type: 'auth/connect' }
  | { type: 'auth/check' }
  | { type: 'auth/disconnect' }
  | { type: 'settings/setPaused'; paused: boolean }
  | { type: 'settings/setExcludedFolders'; folderIds: string[] }
  | { type: 'doc/active'; docId: string };

export interface Reply {
  ok: boolean;
  error?: string;
}

export function send(message: Message): Promise<Reply> {
  return chrome.runtime.sendMessage(message);
}
