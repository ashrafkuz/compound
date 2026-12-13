// Decides what to index and what to remove after listing Drive. Pure, so it is tested directly.
import { MAX_FILE_BYTES, type DriveItem } from '../sources/drive';

/** fileId -> the modifiedTime we last finished with. */
export type IndexedMap = Record<string, string>;

export interface SyncPlan {
  /** Files to send to the backend, newest first. */
  toIndex: string[];
  /** Files the backend holds that are gone, excluded or too large now. */
  toPrune: string[];
  /** Files that count towards "Indexed X of Y". */
  total: number;
}

/** True if the item sits inside an excluded folder at any depth. */
export function isExcluded(item: DriveItem, excluded: ReadonlySet<string>, parentsOf: ReadonlyMap<string, string[]>): boolean {
  if (!excluded.size) return false;
  const seen = new Set<string>();
  const stack = [...(item.parents ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (excluded.has(id)) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(parentsOf.get(id) ?? []));
  }
  return false;
}

export function planSync(files: DriveItem[], folders: DriveItem[], excludedFolderIds: string[], indexed: IndexedMap): SyncPlan {
  const excluded = new Set(excludedFolderIds);
  const parentsOf = new Map(folders.map((f) => [f.id, f.parents ?? []]));
  const keep = files.filter((f) => !(f.size && Number(f.size) > MAX_FILE_BYTES) && !isExcluded(f, excluded, parentsOf));
  const keepIds = new Set(keep.map((f) => f.id));

  const toIndex = keep
    .filter((f) => indexed[f.id] !== f.modifiedTime)
    .sort((a, b) => Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime))
    .map((f) => f.id);
  const toPrune = Object.keys(indexed).filter((id) => !keepIds.has(id));
  return { toIndex, toPrune, total: keep.length };
}
