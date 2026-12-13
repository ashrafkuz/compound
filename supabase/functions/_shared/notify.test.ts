import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_SETTINGS, decideCard, mergeSettings, requiredConfidence, settingsFromRow } from './notify.ts';

const now = new Date('2026-03-10T15:00:00Z');
const base = { confidence: 0.85, docId: 'doc-a', settings: DEFAULT_USER_SETTINGS, notUseful: 0, recent: [], now };
const at = (iso: string, docId = 'doc-x') => ({ docId, notifiedAt: new Date(iso) });

describe('when a card may be shown', () => {
  it('needs 0.8, or 0.92 in quiet mode', () => {
    expect(decideCard({ ...base, confidence: 0.79 })).toEqual({ show: false, reason: 'low_confidence' });
    expect(decideCard(base)).toEqual({ show: true });
    const quiet = { ...DEFAULT_USER_SETTINGS, quietMode: true };
    expect(decideCard({ ...base, settings: quiet, confidence: 0.91 })).toMatchObject({ show: false, reason: 'low_confidence' });
    expect(decideCard({ ...base, settings: quiet, confidence: 0.92 })).toEqual({ show: true });
  });

  it('each "not useful" on the same past file raises the bar', () => {
    expect(requiredConfidence(false, 0)).toBe(0.8);
    expect(requiredConfidence(false, 2)).toBeCloseTo(0.9);
    expect(requiredConfidence(true, 10)).toBe(0.99);
    expect(decideCard({ ...base, notUseful: 1, confidence: 0.84 })).toMatchObject({ show: false, reason: 'low_confidence' });
  });

  it('shows at most one card per doc per hour', () => {
    expect(decideCard({ ...base, recent: [at('2026-03-10T14:30:00Z', 'doc-a')] })).toMatchObject({ reason: 'doc_cooldown' });
    expect(decideCard({ ...base, recent: [at('2026-03-10T13:59:00Z', 'doc-a')] })).toEqual({ show: true });
    expect(decideCard({ ...base, recent: [at('2026-03-10T14:30:00Z', 'doc-b')] })).toEqual({ show: true });
  });

  it('shows at most three cards per day (UTC), counting dismissed ones', () => {
    const three = [at('2026-03-10T01:00:00Z'), at('2026-03-10T05:00:00Z'), at('2026-03-10T09:00:00Z')];
    expect(decideCard({ ...base, recent: three })).toMatchObject({ reason: 'daily_limit' });
    expect(decideCard({ ...base, recent: three.slice(1) })).toEqual({ show: true });
    // Yesterday's cards do not count.
    expect(decideCard({ ...base, recent: [at('2026-03-09T23:00:00Z'), ...three.slice(1)] })).toEqual({ show: true });
  });

  it('never while paused', () => {
    expect(decideCard({ ...base, settings: { ...DEFAULT_USER_SETTINGS, paused: true } })).toMatchObject({ reason: 'paused' });
  });
});

describe('settings input', () => {
  it('merges known fields and validates them', () => {
    expect(mergeSettings(DEFAULT_USER_SETTINGS, { quietMode: true })).toEqual({ ...DEFAULT_USER_SETTINGS, quietMode: true });
    expect(mergeSettings(DEFAULT_USER_SETTINGS, { excludedFolderIds: ['a1', 'a1', 'b-2'] })).toMatchObject({ excludedFolderIds: ['a1', 'b-2'] });
    expect(typeof mergeSettings(DEFAULT_USER_SETTINGS, { quietMode: 'yes' })).toBe('string');
    expect(typeof mergeSettings(DEFAULT_USER_SETTINGS, { excludedFolderIds: ['../x'] })).toBe('string');
    expect(typeof mergeSettings(DEFAULT_USER_SETTINGS, { excludedFolderIds: Array(501).fill('a') })).toBe('string');
    expect(typeof mergeSettings(DEFAULT_USER_SETTINGS, { admin: true })).toBe('string');
    expect(typeof mergeSettings(DEFAULT_USER_SETTINGS, [])).toBe('string');
  });

  it('reads malformed stored settings as defaults', () => {
    expect(settingsFromRow(null)).toEqual(DEFAULT_USER_SETTINGS);
    expect(settingsFromRow({ paused: true, settings: { quietMode: 1, excludedFolderIds: ['ok', 3, '../no'] } })).toEqual({ paused: true, quietMode: false, excludedFolderIds: ['ok'] });
  });
});
