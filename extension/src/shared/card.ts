// Milestone 5: the notification card shown on top of a Google Doc. Pure parts, tested directly.
// The card carries only what the server returned about the match (file name and the "why" sentence);
// the content script never reads the doc's own text.

/** What the background sends the content script. */
export interface CardContent {
  matchId: string;
  docId: string;
  fileName: string;
  why: string;
}

/** What the background keeps (session storage) to act on a card's buttons. The link never goes to the page. */
export interface CardRecord extends CardContent {
  fileId: string;
  link: string;
  shownAt: number;
}

export const CARD_TITLE = "you've done part of this before.";

/** Only Google Docs / Drive links are opened. Anything else from the server is refused. */
export function isSafeSourceLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'docs.google.com' || u.hostname === 'drive.google.com');
  } catch {
    return false;
  }
}

const MATCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isMatchId = (x: unknown): x is string => typeof x === 'string' && MATCH_ID.test(x);

/** Trims server text for the card: one line of file name, a short "why". */
export function cardText(c: CardContent): { title: string; file: string; why: string } {
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  return { title: CARD_TITLE, file: clip(c.fileName.replace(/\s+/g, ' ').trim(), 80), why: clip(c.why.replace(/\s+/g, ' ').trim(), 220) };
}

/** Validates a card/show message arriving in the content script. */
export function parseCard(x: unknown): CardContent | null {
  if (!x || typeof x !== 'object') return null;
  const c = x as Record<string, unknown>;
  if (!isMatchId(c.matchId) || typeof c.docId !== 'string' || typeof c.fileName !== 'string' || typeof c.why !== 'string') return null;
  return { matchId: c.matchId, docId: c.docId, fileName: c.fileName, why: c.why };
}

/** Keeps the newest cards only. */
export function withCard(cards: Record<string, CardRecord>, card: CardRecord, keep = 20): Record<string, CardRecord> {
  const all = Object.values({ ...cards, [card.matchId]: card }).sort((a, b) => b.shownAt - a.shownAt).slice(0, keep);
  return Object.fromEntries(all.map((c) => [c.matchId, c]));
}

// Milestone 11: the brief variant of the card. It carries the doc ID and the short name the server
// gave the brief, nothing else.
export interface BriefCardContent {
  docId: string;
  title: string;
}

export const BRIEF_CARD_TITLE = 'start a project from this brief?';
export const BRIEF_CARD_BODY = 'compound can pull out the requirements and show which ones your past work already covers.';

const DOC_ID = /^[\w-]{20,}$/;
export const isDocId = (x: unknown): x is string => typeof x === 'string' && DOC_ID.test(x);

export function parseBriefCard(x: unknown): BriefCardContent | null {
  if (!x || typeof x !== 'object') return null;
  const c = x as Record<string, unknown>;
  if (!isDocId(c.docId) || typeof c.title !== 'string') return null;
  return { docId: c.docId, title: c.title };
}

export function briefCardText(c: BriefCardContent): { title: string; file: string; body: string } {
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  return { title: BRIEF_CARD_TITLE, file: clip(c.title.replace(/\s+/g, ' ').trim() || 'this doc', 80), body: BRIEF_CARD_BODY };
}
