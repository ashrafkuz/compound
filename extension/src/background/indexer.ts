// Background indexing. Runs in resumable steps from an alarm, because Chrome stops idle service
// workers. All progress lives in chrome.storage, so a stopped worker picks up where it left off.
// Each linked Google account is listed and indexed separately; the server reads Drive with that
// account's token. Queue and index keys are "account:fileId".
import type { DriveItem } from '../shared/drive';
import { planSync } from '../shared/syncPlan';
import { DEFAULT_INDEX, type IndexState, indexKey, readAuth, readIndex, readSettings, splitIndexKey, writeIndex } from '../shared/state';
import { API_URL, ApiError, SessionError, api, logEvent, type IngestResponse } from './api';
import { markAccountReconnect } from './auth';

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

/** Forget local progress (on sign-out or delete). The next tick starts from a fresh listing. */
export async function resetIndex(): Promise<void> {
  await writeIndex(DEFAULT_INDEX);
}

/** Ask for a fresh Drive listing on the next tick (after a settings change, or an account added or removed). */
// Kept outside the index state, so a tick that is already running can't overwrite the request.
const RELIST_KEY = 'relistRequested';

export async function requestRelist(): Promise<void> {
  await chrome.storage.local.set({ [RELIST_KEY]: true });
  void runIndexTick();
}

async function relistRequested(): Promise<boolean> {
  return Boolean((await chrome.storage.local.get(RELIST_KEY))[RELIST_KEY]);
}

async function canRun(): Promise<boolean> {
  const [auth, settings] = await Promise.all([readAuth(), readSettings()]);
  return Boolean(API_URL) && auth.status === 'connected' && Boolean(auth.session) && !settings.paused;
}

/** Keys of `indexed` that belong to one account, as a plain fileId map for planSync. */
function indexedFor(account: string, indexed: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, modified] of Object.entries(indexed)) {
    const k = splitIndexKey(key);
    if (k.account === account) out[k.fileId] = modified;
  }
  return out;
}

async function list(state: IndexState): Promise<IndexState> {
  await writeIndex({ ...state, status: 'listing', message: undefined });
  const [auth, settings] = await Promise.all([readAuth(), readSettings()]);
  const accounts = auth.accounts.filter((a) => !a.needsReconnect);
  const linked = new Set(auth.accounts.map((a) => a.sub));

  // Files of accounts that are no longer linked: the server already deleted them with the account.
  const indexed: Record<string, string> = {};
  for (const [key, modified] of Object.entries(state.indexed)) if (linked.has(splitIndexKey(key).account)) indexed[key] = modified;

  const queue: string[] = [];
  const pendingModified: Record<string, string> = {};
  let total = 0;
  for (const account of accounts) {
    let listing: { files: DriveItem[]; folders: DriveItem[] };
    try {
      listing = await api<{ files: DriveItem[]; folders: DriveItem[] }>(`/drive/files?account=${encodeURIComponent(account.sub)}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'account_reconnect') {
        await markAccountReconnect(account.sub);
        continue;
      }
      throw e;
    }
    const mine = indexedFor(account.sub, indexed);
    const plan = planSync(listing.files, listing.folders, settings.excludedFolderIds, mine);
    if (plan.toPrune.length) {
      await api('/prune', { body: { account: account.sub, fileIds: plan.toPrune } });
      for (const id of plan.toPrune) delete indexed[indexKey(account.sub, id)];
    }
    const modified = new Map(listing.files.map((f) => [f.id, f.modifiedTime]));
    for (const id of plan.toIndex) {
      const key = indexKey(account.sub, id);
      queue.push(key);
      pendingModified[key] = modified.get(id)!;
    }
    total += plan.total;
  }
  return { ...state, status: queue.length ? 'indexing' : 'done', total, queue, indexed, lastListedAt: Date.now(), pendingModified };
}

/** One step of indexing. Safe to call often; only one runs at a time. */
export async function runIndexTick(): Promise<void> {
  if (running) return;
  running = true;
  let relistNow = false;
  const started = Date.now();
  try {
    if (!(await canRun())) return;
    let state = await readIndex();

    if ((await relistRequested()) || !state.lastListedAt || Date.now() - state.lastListedAt > RELIST_EVERY_MS) {
      await chrome.storage.local.remove(RELIST_KEY);
      state = await list(state);
      await writeIndex(state);
    }

    // A few workers share one queue. JavaScript runs one callback at a time, so updating `state` between awaits is safe.
    let stop = false;
    let failure: unknown;
    const inFlight = new Set<string>();
    const skipAccounts = new Set<string>();
    const worker = async () => {
      while (!stop && Date.now() - started < TICK_BUDGET_MS) {
        if (await relistRequested()) { stop = true; relistNow = true; return; } // An account or folder changed: list again now.
        const key = state.queue.find((k) => !inFlight.has(k) && !skipAccounts.has(splitIndexKey(k).account));
        if (!key) return;
        if (!(await canRun())) { stop = true; return; } // Pause stops reading straight away.
        const { account, fileId } = splitIndexKey(key);
        inFlight.add(key);
        try {
          const result = await api<IngestResponse>('/ingest', { body: { account, fileId } });
          if (result.status === 'budget') {
            state = { ...state, status: 'budget', message: result.reason };
            stop = true;
            return;
          }
          const pending = { ...state.pendingModified };
          const modifiedTime = pending[key] ?? new Date().toISOString();
          delete pending[key];
          state = {
            ...state,
            status: 'indexing',
            queue: state.queue.filter((k) => k !== key),
            indexed: { ...state.indexed, [key]: modifiedTime },
            failed: state.failed + (result.status === 'failed' ? 1 : 0),
            pendingModified: pending,
            message: undefined,
          };
          await writeIndex(state);
        } catch (e) {
          if (e instanceof ApiError && e.code === 'account_reconnect') {
            // Leave this account's files queued; the others carry on.
            skipAccounts.add(account);
            await markAccountReconnect(account);
          } else {
            failure ??= e;
            stop = true;
          }
        } finally {
          inFlight.delete(key);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
    if (failure) throw failure;

    if (!state.queue.length && state.status !== 'budget') state = { ...state, status: 'done' };
    else if (skipAccounts.size && state.queue.every((k) => skipAccounts.has(splitIndexKey(k).account))) {
      state = { ...state, status: 'error', message: 'Reconnect the Google account marked below to finish indexing it.' };
    }
    await writeIndex(state);
  } catch (e) {
    const state = await readIndex();
    if (e instanceof SessionError) {
      await writeIndex({ ...state, status: 'error', message: 'Connect Google again to keep indexing.' });
    } else if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
      logEvent('index_error', { stage: 'api', status: e.status, code: e.code });
      await writeIndex({ ...state, status: 'error', message: `${e.message}` });
    } else if (e instanceof ApiError || e instanceof TypeError) {
      // TypeError is what fetch throws when offline. The next tick tries again.
      await writeIndex({ ...state, status: 'error', message: "Can't reach Compound's server right now. It will try again." });
    } else {
      await writeIndex({ ...state, status: 'error', message: 'Indexing hit a problem. It will try again.' });
    }
  } finally {
    running = false;
    if (relistNow) void runIndexTick();
  }
}
