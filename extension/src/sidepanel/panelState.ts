// Pure logic for the side panel (milestones 7 and 8), tested directly.
import type { DocResult, MatchView } from '../shared/docCheck';
import type { AuthStatus } from '../shared/state';

export type PanelState =
  | 'loading'
  | 'signed_out'
  | 'reconnect'
  | 'offline'
  | 'paused'
  | 'no_doc'
  | 'error'
  | 'budget'
  | 'not_readable'
  | 'match'
  | 'brief'
  | 'approved'
  | 'nothing';

export interface PanelInput {
  loaded: boolean;
  auth: AuthStatus;
  online: boolean;
  paused: boolean;
  docId: string | null;
  result: DocResult | undefined;
  /** The first load of this doc's matches has not finished. */
  matchesLoading: boolean;
  loadError: boolean;
  latest: MatchView | undefined;
}

/** Which state the doc view is in. Order matters: sign-in, then network, then pause, then the doc. */
export function panelState(i: PanelInput): PanelState {
  if (!i.loaded) return 'loading';
  if (i.auth === 'signed_out' || i.auth === 'connecting') return 'signed_out';
  if (i.auth === 'needs_reconnect') return 'reconnect';
  if (!i.online) return 'offline';
  if (i.paused) return 'paused';
  if (!i.docId) return 'no_doc';
  if (i.matchesLoading) return 'loading';
  if (i.latest) return 'match';
  if (i.loadError) return 'error';
  switch (i.result?.status) {
    case 'budget':
      return 'budget';
    case 'error':
      return 'error';
    case 'not_readable':
      return 'not_readable';
    case 'brief':
      return 'brief';
    case 'approved':
      return 'approved';
    default:
      return 'nothing';
  }
}

export const STATE_COPY: Record<Exclude<PanelState, 'match'>, string> = {
  loading: 'Looking up this doc.',
  signed_out: 'Connect Google to get started. Compound reads your Drive and the doc you have open, and only you see what it finds.',
  reconnect: 'Your Compound sign-in has ended. Reconnect Google to keep going.',
  offline: "You're offline. Compound will check again when you're back.",
  paused: 'Compound is paused. Nothing is being read.',
  no_doc: 'Open a Google Doc, Slides, Canvas, Word on the web, Notion or Overleaf. Compound looks for past work that helps with it.',
  error: 'The last check did not finish. Compound will try again.',
  budget: 'The check limit is reached. Compound will try again later.',
  not_readable: 'None of your linked Google accounts can open this doc. Add the account that owns it in settings.',
  nothing: 'Nothing useful for this doc yet. Compound will stay quiet until it finds something.',
  brief: "This doc looks like a brief. Compound doesn't match briefs against your past work, but it can start a project from one.",
  approved: "You're on a part of your project where you already chose past work. See it in the project tab.",
};

/** Matches the student hasn't turned away, newest first. */
export function visibleMatches(matches: MatchView[]): MatchView[] {
  return matches.filter((m) => m.status !== 'not_useful' && m.status !== 'dismissed');
}

/** How long after "open" on a card the side panel keeps that doc's match while the source is in front. */
export const PIN_MS = 2 * 60 * 60 * 1000;

export interface Pinned {
  docId: string;
  sourceFileId: string;
  at: number;
}

/** The doc the panel is about: the one in front, unless the source opened from a card is (or nothing is). */
export function panelDoc(activeDocId: string | null, pinned: Pinned | null, now: number): string | null {
  const pin = pinned && now - pinned.at < PIN_MS ? pinned : null;
  if (pin && (!activeDocId || activeDocId === pin.sourceFileId)) return pin.docId;
  return activeDocId;
}

export const STATUS_LABEL: Record<MatchView['status'], string> = {
  new: 'found',
  shown: 'shown',
  opened: 'opened',
  not_useful: 'not useful',
  dismissed: 'not now',
};

// ---------------------------------------------------------------------------------------------
// Milestone 8: the excluded-folders picker.

export interface Folder {
  id: string;
  name: string;
  parents: string[];
}

export interface FolderRow {
  id: string;
  name: string;
  /** "Parent / Child / Folder" */
  path: string;
  depth: number;
  checked: boolean;
  /** An ancestor is excluded, so this folder is excluded already. */
  inherited: boolean;
}

/**
 * Rows for the picker: a tree in path order (depth for indentation), narrowed by a search. Folders
 * whose parent isn't listed (shared with the student, or My Drive's root) sit at the top level.
 */
export function folderRows(folders: Folder[], excluded: ReadonlySet<string>, query = ''): FolderRow[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain = (f: Folder): Folder[] => {
    const out: Folder[] = [f];
    const seen = new Set([f.id]);
    let p = f.parents.find((id) => byId.has(id));
    while (p && !seen.has(p) && out.length < 50) {
      const parent = byId.get(p)!;
      out.unshift(parent);
      seen.add(p);
      p = parent.parents.find((id) => byId.has(id));
    }
    return out;
  };
  const q = query.trim().toLowerCase();
  const rows = folders.map((f) => {
    const c = chain(f);
    return {
      id: f.id,
      name: f.name,
      path: c.map((x) => x.name).join(' / '),
      sortKey: c.map((x) => `${x.name.toLowerCase()}\u0000${x.id}`).join('\u0001'),
      depth: c.length - 1,
      checked: excluded.has(f.id),
      inherited: c.slice(0, -1).some((x) => excluded.has(x.id)),
    };
  });
  return rows
    .filter((r) => !q || r.path.toLowerCase().includes(q))
    .sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0))
    .map(({ sortKey: _s, ...r }) => r);
}

/** The typed confirmation for "delete all data". */
export const DELETE_WORD = 'delete';
export const deleteConfirmed = (typed: string) => typed.trim().toLowerCase() === DELETE_WORD;
