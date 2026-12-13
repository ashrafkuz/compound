// Background indexing. Runs in small, resumable steps from an alarm, because Chrome stops idle
// service workers. All progress lives in chrome.storage, so a stopped worker picks up where it left off.
import { DriveError, listFolders, listIndexableFiles } from '../sources/drive';
import { planSync } from '../shared/syncPlan';
import { DEFAULT_INDEX, type IndexState, readAuth, readIndex, readSettings, writeIndex } from '../shared/state';
import { API_URL, ApiError, api, logEvent, type IngestResponse } from './api';
import { AuthError } from './auth';

export const INDEX_ALARM = 'compound-index';
const RELIST_EVERY_MS = 24 * 60 * 60 * 1000;
/** Stop starting new files after this long, so a tick ends before the next alarm. Active requests keep the worker alive. */
const TICK_BUDGET_MS = 50_000;
/** Files read at the same time. Each one is a Drive download, text extraction and one embedding call on the server. */
export const PARALLEL_FILES = 6;

let running = false;

export function scheduleIndexing(): void {
  chrome.alarms.create(INDEX_ALARM, { periodInMinutes: 1, delayInMinutes: 0.1 });
}

/** Forget local progress (on disconnect or delete). The next tick starts from a fresh listing. */
export async function resetIndex(): Promise<void> {
  await writeIndex(DEFAULT_INDEX);
}

/** Ask for a fresh Drive listing on the next tick (after a settings change such as excluded folders). */
export async function requestRelist(): Promise<void> {
  const state = await readIndex();
  await writeIndex({ ...state, lastListedAt: 0 });
  void runIndexTick();
}

async function canRun(): Promise<boolean> {
  const [auth, settings] = await Promise.all([readAuth(), readSettings()]);
  return Boolean(API_URL) && auth.status === 'connected' && !settings.paused;
}

async function list(state: IndexState): Promise<IndexState> {
  await writeIndex({ ...state, status: 'listing', message: undefined });
  const [files, folders, settings] = await Promise.all([listIndexableFiles(), listFolders(), readSettings()]);
  const plan = planSync(files, folders, settings.excludedFolderIds, state.indexed);

  const indexed = { ...state.indexed };
  if (plan.toPrune.length) {
    await api('/prune', { body: { fileIds: plan.toPrune } });
    for (const id of plan.toPrune) delete indexed[id];
  }
  const modified = new Map(files.map((f) => [f.id, f.modifiedTime]));
  // Remember modified times now so each queued file is checked against what was listed.
  return {
    ...state,
    status: plan.toIndex.length ? 'indexing' : 'done',
    total: plan.total,
    queue: plan.toIndex,
    indexed,
    lastListedAt: Date.now(),
    pendingModified: Object.fromEntries(plan.toIndex.map((id) => [id, modified.get(id)!])),
  };
}

/** One step of indexing. Safe to call often; only one runs at a time. */
export async function runIndexTick(): Promise<void> {
  if (running) return;
  running = true;
  const started = Date.now();
  try {
    if (!(await canRun())) return;
    let state = await readIndex();

    if (!state.lastListedAt || Date.now() - state.lastListedAt > RELIST_EVERY_MS) {
      state = await list(state);
      await writeIndex(state);
    }

    // A few workers share one queue. JavaScript runs one callback at a time, so updating `state` between awaits is safe.
    let stop = false;
    let failure: unknown;
    const inFlight = new Set<string>();
    const worker = async () => {
      while (!stop && Date.now() - started < TICK_BUDGET_MS) {
        const fileId = state.queue.find((id) => !inFlight.has(id));
        if (!fileId) return;
        if (!(await canRun())) { stop = true; return; } // Pause stops reading straight away.
        inFlight.add(fileId);
        try {
          const result = await api<IngestResponse>('/ingest', { body: { fileId } });
          if (result.status === 'budget') {
            state = { ...state, status: 'budget', message: result.reason };
            stop = true;
            return;
          }
          const pending = { ...state.pendingModified };
          const modifiedTime = pending[fileId] ?? new Date().toISOString();
          delete pending[fileId];
          state = {
            ...state,
            status: 'indexing',
            queue: state.queue.filter((id) => id !== fileId),
            indexed: { ...state.indexed, [fileId]: modifiedTime },
            failed: state.failed + (result.status === 'failed' ? 1 : 0),
            pendingModified: pending,
            message: undefined,
          };
          await writeIndex(state);
        } catch (e) {
          failure ??= e;
          stop = true;
        } finally {
          inFlight.delete(fileId);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
    if (failure) throw failure;
    if (!state.queue.length && state.status !== 'budget') state = { ...state, status: 'done' };
    await writeIndex(state);
  } catch (e) {
    const state = await readIndex();
    if (e instanceof AuthError) {
      await writeIndex({ ...state, status: 'error', message: 'Reconnect Google to keep indexing.' });
    } else if (e instanceof DriveError) {
      logEvent('index_error', { stage: 'drive_list', status: e.status, reason: e.reason });
      await writeIndex({ ...state, status: 'error', message: driveMessage(e) });
    } else if (e instanceof ApiError || e instanceof TypeError) {
      // TypeError is what fetch throws when offline. The next tick tries again.
      await writeIndex({ ...state, status: 'error', message: "Can't reach Compound's server right now. It will try again." });
    } else {
      await writeIndex({ ...state, status: 'error', message: 'Indexing hit a problem. It will try again.' });
    }
  } finally {
    running = false;
  }
}

/** Plain words for the Drive errors a student can act on. */
export function driveMessage(e: DriveError): string {
  if (e.reason === 'accessNotConfigured' || e.reason === 'SERVICE_DISABLED') return 'Google Drive is turned off for this app. It will try again.';
  if (e.status === 403 || e.status === 401) return `Google Drive refused access (${e.reason}). Try a personal Google account.`;
  return `Google Drive had a problem (${e.status}). It will try again.`;
}
