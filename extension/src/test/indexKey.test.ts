import { describe, expect, it } from 'vitest';
import { indexKey, splitIndexKey } from '../shared/state';

describe('index keys', () => {
  it('round-trips account and file ID', () => {
    const key = indexKey('1234567890', '1AbC-def_ghi');
    expect(splitIndexKey(key)).toEqual({ account: '1234567890', fileId: '1AbC-def_ghi' });
  });
});
