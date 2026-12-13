// Milestone 6: when a found match may interrupt the student with a card (spec section 10).
// The rules live on the server so they hold whatever the extension does, and so they can be tested.
//
// - Only useful matches at or above 0.8 confidence (0.92 in quiet mode).
// - Each "not useful" on a past file raises the bar for that file, for that student.
// - At most one card per doc per hour, and three per student per day (UTC).
// - Never the same past file twice for one doc (check.ts already never matches it again).
// - A dismissed card still counts: the limits use notified_at, which a later status never clears.

export interface UserSettings {
  paused: boolean;
  quietMode: boolean;
  /** Drive folder IDs whose files Compound must never read. */
  excludedFolderIds: string[];
}

export const DEFAULT_USER_SETTINGS: UserSettings = { paused: false, quietMode: false, excludedFolderIds: [] };

export interface Notified {
  docId: string;
  notifiedAt: Date;
}

export interface NotifyStore {
  getSettings(owner: string): Promise<UserSettings>;
  saveSettings(owner: string, settings: UserSettings): Promise<void>;
  /** Matches shown as a card at or after `since`. */
  notifiedSince(owner: string, since: Date): Promise<Notified[]>;
  /** How many matches pointing at this past file the student marked not useful. */
  notUsefulCount(owner: string, fileId: string): Promise<number>;
  /** Records that the match was shown as a card: notified_at = at, status = 'shown'. */
  markNotified(owner: string, id: string, at: Date): Promise<void>;
}

export const CARD_CONFIDENCE = 0.8;
export const QUIET_CONFIDENCE = 0.92;
/** Added to the bar for each "not useful" on the same past file. */
export const NOT_USEFUL_PENALTY = 0.05;
export const MAX_REQUIRED_CONFIDENCE = 0.99;
export const DOC_COOLDOWN_MS = 60 * 60 * 1000;
export const CARDS_PER_DAY = 3;

export function requiredConfidence(quietMode: boolean, notUseful: number): number {
  const base = quietMode ? QUIET_CONFIDENCE : CARD_CONFIDENCE;
  return Math.min(MAX_REQUIRED_CONFIDENCE, base + Math.max(0, notUseful) * NOT_USEFUL_PENALTY);
}

export function dayStartUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export type CardDecision = { show: true } | { show: false; reason: 'low_confidence' | 'doc_cooldown' | 'daily_limit' | 'paused' };

/** The pure rule. `recent` must cover both the last hour and the current UTC day. */
export function decideCard(input: {
  confidence: number;
  docId: string;
  settings: UserSettings;
  notUseful: number;
  recent: Notified[];
  now: Date;
}): CardDecision {
  const { confidence, docId, settings, notUseful, recent, now } = input;
  if (settings.paused) return { show: false, reason: 'paused' };
  if (confidence < requiredConfidence(settings.quietMode, notUseful)) return { show: false, reason: 'low_confidence' };
  const hourAgo = now.getTime() - DOC_COOLDOWN_MS;
  if (recent.some((n) => n.docId === docId && n.notifiedAt.getTime() > hourAgo)) return { show: false, reason: 'doc_cooldown' };
  const dayStart = dayStartUtc(now).getTime();
  if (recent.filter((n) => n.notifiedAt.getTime() >= dayStart).length >= CARDS_PER_DAY) return { show: false, reason: 'daily_limit' };
  return { show: true };
}

/** Applies the rule to a freshly found match and records the card when it may be shown. */
export async function maybeNotify(
  store: NotifyStore & { logEvent(owner: string, type: string, props: Record<string, unknown>): Promise<void> },
  owner: string,
  match: { id: string; docId: string; fileId: string; confidence: number },
  settings: UserSettings,
  now: Date,
): Promise<CardDecision> {
  const since = new Date(Math.min(dayStartUtc(now).getTime(), now.getTime() - DOC_COOLDOWN_MS));
  const [recent, notUseful] = await Promise.all([store.notifiedSince(owner, since), store.notUsefulCount(owner, match.fileId)]);
  const decision = decideCard({ confidence: match.confidence, docId: match.docId, settings, notUseful, recent, now });
  if (decision.show) {
    await store.markNotified(owner, match.id, now);
    await store.logEvent(owner, 'notification_shown', { match: match.id, confidence: match.confidence });
  } else {
    await store.logEvent(owner, 'notification_held', { match: match.id, reason: decision.reason });
  }
  return decision;
}

const FOLDER_ID = /^[\w-]{1,128}$/;
export const MAX_EXCLUDED_FOLDERS = 500;

/** Validates POST /settings. Returns the merged settings, or an error message. */
export function mergeSettings(current: UserSettings, input: unknown): UserSettings | string {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Settings must be an object.';
  const i = input as Record<string, unknown>;
  const next = { ...current };
  for (const key of Object.keys(i)) {
    if (!['paused', 'quietMode', 'excludedFolderIds'].includes(key)) return `Unknown setting ${key.slice(0, 40)}.`;
  }
  if (i.paused !== undefined) {
    if (typeof i.paused !== 'boolean') return 'paused must be true or false.';
    next.paused = i.paused;
  }
  if (i.quietMode !== undefined) {
    if (typeof i.quietMode !== 'boolean') return 'quietMode must be true or false.';
    next.quietMode = i.quietMode;
  }
  if (i.excludedFolderIds !== undefined) {
    const ids = i.excludedFolderIds;
    if (!Array.isArray(ids) || ids.length > MAX_EXCLUDED_FOLDERS || !ids.every((x) => typeof x === 'string' && FOLDER_ID.test(x))) {
      return 'excludedFolderIds must be a list of folder IDs.';
    }
    next.excludedFolderIds = [...new Set(ids as string[])];
  }
  return next;
}

/** Reads stored settings defensively; anything malformed falls back to the default. */
export function settingsFromRow(row: { paused?: unknown; settings?: unknown } | null): UserSettings {
  const s = (row?.settings && typeof row.settings === 'object' ? row.settings : {}) as Record<string, unknown>;
  const folders = Array.isArray(s.excludedFolderIds) ? s.excludedFolderIds.filter((x): x is string => typeof x === 'string' && FOLDER_ID.test(x)) : [];
  return { paused: row?.paused === true, quietMode: s.quietMode === true, excludedFolderIds: folders };
}
