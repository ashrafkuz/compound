import { describe, expect, it } from 'vitest';
import type { DriveItem } from '../sources/drive';
import { isExcluded, planSync } from '../shared/syncPlan';

const file = (id: string, modifiedTime: string, parents: string[] = ['root'], size?: string): DriveItem => ({
  id, name: id, mimeType: 'application/pdf', modifiedTime, parents, size,
});

describe('planSync', () => {
  const folders: DriveItem[] = [
    { id: 'private', name: 'Private', mimeType: 'folder', modifiedTime: '', parents: ['root'] },
    { id: 'deep', name: 'Deep', mimeType: 'folder', modifiedTime: '', parents: ['private'] },
  ];

  it('queues new and changed files newest first, and skips unchanged ones', () => {
    const files = [file('a', '2026-01-01T00:00:00Z'), file('b', '2026-03-01T00:00:00Z'), file('c', '2026-02-01T00:00:00Z')];
    const plan = planSync(files, folders, [], { a: '2026-01-01T00:00:00Z', c: '2025-12-01T00:00:00Z' });
    expect(plan.toIndex).toEqual(['b', 'c']);
    expect(plan.total).toBe(3);
  });

  it('never queues files inside an excluded folder, at any depth, and prunes them', () => {
    const files = [file('a', '2026-01-01T00:00:00Z', ['deep']), file('b', '2026-01-01T00:00:00Z')];
    const plan = planSync(files, folders, ['private'], { a: '2026-01-01T00:00:00Z' });
    expect(plan.toIndex).toEqual(['b']);
    expect(plan.toPrune).toEqual(['a']);
    expect(plan.total).toBe(1);
  });

  it('prunes files that disappeared from Drive', () => {
    expect(planSync([], folders, [], { gone: '2026-01-01T00:00:00Z' }).toPrune).toEqual(['gone']);
  });

  it('leaves out files over 10 MB', () => {
    const plan = planSync([file('big', '2026-01-01T00:00:00Z', ['root'], String(20 * 1024 * 1024))], folders, [], {});
    expect(plan.total).toBe(0);
  });

  it('survives folder cycles', () => {
    const loop: DriveItem[] = [
      { id: 'x', name: 'x', mimeType: 'folder', modifiedTime: '', parents: ['y'] },
      { id: 'y', name: 'y', mimeType: 'folder', modifiedTime: '', parents: ['x'] },
    ];
    expect(isExcluded(file('f', '', ['x']), new Set(['z']), new Map(loop.map((f) => [f.id, f.parents!])))).toBe(false);
  });
});
