import { describe, expect, it } from 'vitest';
import { FIRST_CHECK_AFTER_MS, MAX_DOC_RESULTS, RECHECK_EVERY_MS, dueForCheck, resultLine, withResult, type MatchView } from '../shared/docCheck';
import { visibleMatches } from '../sidepanel/panelState';

const active = { docId: 'd', tabId: 1, since: 0 };

describe('when to check the open doc', () => {
  it('waits two minutes in front before the first check', () => {
    expect(dueForCheck(FIRST_CHECK_AFTER_MS - 1, active, undefined)).toBe(false);
    expect(dueForCheck(FIRST_CHECK_AFTER_MS, active, undefined)).toBe(true);
  });
  it('then checks at most every five minutes', () => {
    const last = FIRST_CHECK_AFTER_MS;
    expect(dueForCheck(last + RECHECK_EVERY_MS - 1, active, last)).toBe(false);
    expect(dueForCheck(last + RECHECK_EVERY_MS, active, last)).toBe(true);
  });
  it('never checks without a doc in front', () => {
    expect(dueForCheck(1e12, null, undefined)).toBe(false);
  });
  it('restarts the two minutes when the doc comes back to the front', () => {
    expect(dueForCheck(1e6 + 1000, { ...active, since: 1e6 }, 0)).toBe(false);
  });
});

describe('stored results', () => {
  it('keeps only the newest docs', () => {
    let r = {};
    for (let i = 0; i < MAX_DOC_RESULTS + 5; i++) r = withResult(r, `doc${i}`, { checkedAt: i, status: 'nothing' });
    expect(Object.keys(r)).toHaveLength(MAX_DOC_RESULTS);
    expect(r).not.toHaveProperty('doc0');
    expect(r).toHaveProperty(`doc${MAX_DOC_RESULTS + 4}`);
  });
  it('says plainly why there is nothing to show', () => {
    expect(resultLine({ checkedAt: 1, status: 'nothing' }, false)).toMatch(/stay quiet/);
    expect(resultLine({ checkedAt: 1, status: 'too_little' }, false)).toMatch(/stay quiet/);
    expect(resultLine(undefined, true)).toMatch(/paused/);
    expect(resultLine({ checkedAt: 1, status: 'not_readable' }, false)).toMatch(/linked Google accounts/);
  });
});

describe('side panel', () => {
  it('hides finds the student turned away', () => {
    const m = (id: string, status: MatchView['status']) => ({ id, status }) as MatchView;
    expect(visibleMatches([m('a', 'not_useful'), m('b', 'shown'), m('c', 'dismissed'), m('d', 'opened')]).map((x) => x.id)).toEqual(['b', 'd']);
  });
});
