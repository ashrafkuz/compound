import { describe, expect, it } from 'vitest';
import { cardText, isSafeSourceLink, parseCard, withCard, type CardRecord } from '../shared/card';
import type { MatchView } from '../shared/docCheck';
import { PIN_MS, STATE_COPY, deleteConfirmed, folderRows, panelDoc, panelState, type PanelInput } from '../sidepanel/panelState';

const MATCH_ID = '00000000-0000-4000-8000-000000000001';
const base: PanelInput = { loaded: true, auth: 'connected', online: true, paused: false, docId: 'doc', result: undefined, matchesLoading: false, loadError: false, latest: undefined };

describe('side panel states', () => {
  it('covers loading, signed out, reconnect, offline, paused, no doc', () => {
    expect(panelState({ ...base, loaded: false })).toBe('loading');
    expect(panelState({ ...base, auth: 'signed_out' })).toBe('signed_out');
    expect(panelState({ ...base, auth: 'needs_reconnect' })).toBe('reconnect');
    expect(panelState({ ...base, online: false })).toBe('offline');
    expect(panelState({ ...base, paused: true, latest: {} as MatchView })).toBe('paused');
    expect(panelState({ ...base, docId: null })).toBe('no_doc');
    expect(panelState({ ...base, matchesLoading: true })).toBe('loading');
  });
  it('shows a match first, then the outcome of the last check', () => {
    expect(panelState({ ...base, latest: {} as MatchView, result: { checkedAt: 1, status: 'budget' } })).toBe('match');
    expect(panelState({ ...base, result: { checkedAt: 1, status: 'budget' } })).toBe('budget');
    expect(panelState({ ...base, result: { checkedAt: 1, status: 'error' } })).toBe('error');
    expect(panelState({ ...base, loadError: true })).toBe('error');
    expect(panelState({ ...base, result: { checkedAt: 1, status: 'not_readable' } })).toBe('not_readable');
    expect(panelState({ ...base, result: { checkedAt: 1, status: 'too_little' } })).toBe('nothing');
  });
  it('says the spec\'s words when nothing is found', () => {
    expect(STATE_COPY.nothing.toLowerCase()).toBe('nothing useful for this doc yet. compound will stay quiet until it finds something.');
  });
  it('keeps the doc a card was opened from while its source is in front', () => {
    const pinned = { docId: 'writing', sourceFileId: 'source', at: 1000 };
    expect(panelDoc('source', pinned, 2000)).toBe('writing');
    expect(panelDoc(null, pinned, 2000)).toBe('writing');
    expect(panelDoc('other', pinned, 2000)).toBe('other');
    expect(panelDoc('source', pinned, 1000 + PIN_MS)).toBe('source');
  });
});

describe('excluded-folders picker', () => {
  const folders = [
    { id: 'b', name: 'Bio', parents: ['root'] },
    { id: 'a', name: 'Art', parents: ['root'] },
    { id: 'a1', name: 'Sketches', parents: ['a'] },
    { id: 'a2', name: 'Private', parents: ['a1'] },
    { id: 'loop1', name: 'Loop', parents: ['loop2'] },
    { id: 'loop2', name: 'Loop2', parents: ['loop1'] },
  ];
  it('orders folders as a tree with depth', () => {
    const rows = folderRows(folders.slice(0, 4), new Set());
    expect(rows.map((r) => [r.path, r.depth])).toEqual([['Art', 0], ['Art / Sketches', 1], ['Art / Sketches / Private', 2], ['Bio', 0]]);
  });
  it('marks folders inside an excluded folder', () => {
    const rows = folderRows(folders.slice(0, 4), new Set(['a1']));
    expect(rows.find((r) => r.id === 'a1')).toMatchObject({ checked: true, inherited: false });
    expect(rows.find((r) => r.id === 'a2')).toMatchObject({ checked: false, inherited: true });
    expect(rows.find((r) => r.id === 'b')).toMatchObject({ checked: false, inherited: false });
  });
  it('searches by path and survives parent loops', () => {
    expect(folderRows(folders, new Set(), 'sketch').map((r) => r.id)).toEqual(['a1', 'a2']);
    expect(folderRows(folders, new Set()).length).toBe(6);
  });
  it('asks for the typed word before deleting', () => {
    expect(deleteConfirmed('delete')).toBe(true);
    expect(deleteConfirmed(' DELETE ')).toBe(true);
    expect(deleteConfirmed('del')).toBe(false);
  });
});

describe('notification card', () => {
  it('opens only Google Docs and Drive links', () => {
    expect(isSafeSourceLink('https://docs.google.com/document/d/x/edit')).toBe(true);
    expect(isSafeSourceLink('https://drive.google.com/file/d/x/view')).toBe(true);
    expect(isSafeSourceLink('http://docs.google.com/x')).toBe(false);
    expect(isSafeSourceLink('https://docs.google.com.evil.com/x')).toBe(false);
    expect(isSafeSourceLink('javascript:alert(1)')).toBe(false);
  });
  it('accepts only well-formed card messages', () => {
    expect(parseCard({ matchId: MATCH_ID, docId: 'd', fileName: 'f', why: 'w' })).toEqual({ matchId: MATCH_ID, docId: 'd', fileName: 'f', why: 'w' });
    expect(parseCard({ matchId: 'x', docId: 'd', fileName: 'f', why: 'w' })).toBeNull();
    expect(parseCard({ matchId: MATCH_ID, docId: 'd', fileName: 3, why: 'w' })).toBeNull();
    expect(parseCard(null)).toBeNull();
  });
  it('shows the title, the file and a short why', () => {
    const t = cardText({ matchId: MATCH_ID, docId: 'd', fileName: '  Old\nreport ', why: 'w'.repeat(400) });
    expect(t.title).toBe("you've done part of this before.");
    expect(t.file).toBe('Old report');
    expect(t.why.length).toBeLessThanOrEqual(220);
  });
  it('keeps only the newest cards', () => {
    let cards: Record<string, CardRecord> = {};
    for (let i = 0; i < 25; i++) cards = withCard(cards, { matchId: `m${i}`, docId: 'd', fileName: 'f', why: 'w', fileId: 'x', link: 'l', shownAt: i }, 20);
    expect(Object.keys(cards)).toHaveLength(20);
    expect(cards).not.toHaveProperty('m0');
  });
});
