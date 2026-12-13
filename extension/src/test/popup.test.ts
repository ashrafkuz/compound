import { describe, expect, it } from 'vitest';
import { indexLine } from '../popup/Popup';
import { DEFAULT_INDEX } from '../shared/state';

describe('indexLine', () => {
  it('shows progress as "Indexed X of Y"', () => {
    expect(indexLine({ ...DEFAULT_INDEX, status: 'indexing', total: 600, queue: Array(460).fill('x') })).toBe('Indexed 140 of 600 files');
  });
  it('says nothing before the first run', () => {
    expect(indexLine(DEFAULT_INDEX)).toBeNull();
  });
  it('passes on the reason when stopped', () => {
    expect(indexLine({ ...DEFAULT_INDEX, status: 'budget', message: 'Monthly indexing limit reached.' })).toBe('Monthly indexing limit reached.');
  });
});
