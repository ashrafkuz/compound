// Messages sent to the service worker. Every handler replies with { ok, error? }.
import type { BriefCardContent, CardContent } from './card';

export type Message =
  | { type: 'auth/connect' }
  | { type: 'auth/addAccount'; loginHint?: string }
  | { type: 'auth/removeAccount'; sub: string }
  | { type: 'auth/signOut' }
  | { type: 'auth/check' }
  | { type: 'settings/setPaused'; paused: boolean }
  | { type: 'settings/setQuietMode'; quietMode: boolean }
  | { type: 'settings/setExcludedFolders'; folderIds: string[] }
  | { type: 'data/deleteAll' }
  | { type: 'doc/active'; docId: string }
  | { type: 'doc/checkNow'; docId: string }
  // From the card on a Google Doc (content script). Only the match ID travels; links stay in the background.
  | { type: 'card/open'; matchId: string }
  | { type: 'card/notUseful'; matchId: string }
  | { type: 'card/dismiss'; matchId: string }
  | { type: 'panel/setMatchStatus'; matchId: string; status: 'opened' | 'not_useful' | 'dismissed' }
  // The brief variant of the card (milestone 11), from the content script on the brief's doc.
  | { type: 'brief/start'; docId: string }
  | { type: 'brief/decline'; docId: string }
  | { type: 'brief/dismiss'; docId: string };

/** Sent by the service worker to a Google Docs tab. */
export type TabMessage = { type: 'card/show'; card: CardContent } | { type: 'brief/show'; brief: BriefCardContent } | { type: 'card/hide'; matchId?: string };

export interface Reply {
  ok: boolean;
  error?: string;
}

export function send(message: Message): Promise<Reply> {
  return chrome.runtime.sendMessage(message);
}

