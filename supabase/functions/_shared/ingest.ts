// Ingest one Drive file: read it, skip it if unchanged, chunk it, embed it, store it.
import type { Embedder } from './ai.ts';
import type { Extracted } from './extract.ts';
import { type DriveFile, HttpError, skipReason } from './google.ts';
import { type Chunk, chunkText, countWords, normalizeText, sha256Hex } from './text.ts';

export const MIN_WORDS = 30;
/** Upper bound per file (about 75,000 words) so one huge file cannot eat the budget. */
export const MAX_CHUNKS_PER_FILE = 150;

export interface StoredDocument {
  id: string;
  modifiedAt: string | null;
  contentHash: string | null;
  status: string;
}

export interface DocumentRecord {
  owner: string;
  /** The linked Google account the file was read through. */
  accountSub: string;
  sourceId: string;
  fileId: string;
  name: string;
  mimeType: string;
  link: string | null;
  modifiedAt: string;
  contentHash: string | null;
  wordCount: number;
  permissionNote: string | null;
  status: 'indexed' | 'empty' | 'failed' | 'skipped';
  error: string | null;
}

export interface Store {
  getDocument(owner: string, fileId: string): Promise<StoredDocument | null>;
  /** Insert or update the document row and replace all of its chunks. Returns the document ID. */
  saveDocument(doc: DocumentRecord, chunks: (Chunk & { embedding: number[] })[]): Promise<string>;
  /** Update name, link and dates without touching chunks. */
  touchDocument(id: string, doc: Pick<DocumentRecord, 'accountSub' | 'name' | 'link' | 'modifiedAt' | 'permissionNote'>): Promise<void>;
  spendCents(owner: string | null): Promise<number>;
  logEvent(owner: string, type: string, props: Record<string, unknown>, aiCostCents?: number): Promise<void>;
}

export interface Drive {
  getFile(fileId: string): Promise<DriveFile>;
  readText(file: DriveFile): Promise<Extracted>;
}

export interface Budget {
  userMonthlyCents: number;
  globalMonthlyCents: number;
}

export type IngestResult =
  | { status: 'indexed'; documentId: string; chunks: number; costCents: number }
  | { status: 'unchanged' | 'empty' | 'skipped'; documentId?: string; reason?: string }
  | { status: 'budget'; reason: string };

export interface IngestDeps {
  store: Store;
  drive: Drive;
  embedder: Embedder;
  budget: Budget;
}

function permissionNote(file: DriveFile): string | null {
  return file.ownedByMe === false ? 'Shared with you by someone else. Check before reusing.' : null;
}

/**
 * One Compound user can link several Google accounts that see the same file (a shared doc).
 * Documents are unique per (owner, fileId), so the account that last read a file owns its row.
 */
export async function ingestFile(owner: string, sourceId: string, fileId: string, deps: IngestDeps, accountSub = owner): Promise<IngestResult> {
  const { store, drive, embedder, budget } = deps;
  const file = await drive.getFile(fileId);
  const existing = await store.getDocument(owner, fileId);
  const base = {
    owner,
    accountSub,
    sourceId,
    fileId,
    name: file.name,
    mimeType: file.mimeType,
    link: file.webViewLink ?? null,
    modifiedAt: file.modifiedTime,
    permissionNote: permissionNote(file),
  };

  const skip = skipReason(file);
  if (skip) {
    const documentId = await store.saveDocument({ ...base, contentHash: null, wordCount: 0, status: 'skipped', error: skip }, []);
    return { status: 'skipped', documentId, reason: skip };
  }

  if (existing && existing.status === 'indexed' && existing.modifiedAt && Date.parse(existing.modifiedAt) === Date.parse(file.modifiedTime)) {
    await store.touchDocument(existing.id, base);
    return { status: 'unchanged', documentId: existing.id };
  }

  const extracted = await drive.readText(file);
  const text = normalizeText(extracted.text);
  const hash = await sha256Hex(text);
  const words = countWords(text);

  if (existing && existing.contentHash === hash && existing.status !== 'failed') {
    await store.touchDocument(existing.id, base);
    return { status: 'unchanged', documentId: existing.id };
  }

  if (words < MIN_WORDS) {
    const documentId = await store.saveDocument({ ...base, contentHash: hash, wordCount: words, status: 'empty', error: null }, []);
    return { status: 'empty', documentId };
  }

  const [userSpend, globalSpend] = await Promise.all([store.spendCents(owner), store.spendCents(null)]);
  if (globalSpend >= budget.globalMonthlyCents) {
    await store.logEvent(owner, 'budget_global_reached', { globalSpend });
    return { status: 'budget', reason: 'Compound has paused indexing for everyone this month.' };
  }
  if (userSpend >= budget.userMonthlyCents) {
    await store.logEvent(owner, 'budget_user_reached', { userSpend });
    return { status: 'budget', reason: 'Monthly indexing limit reached. Indexing resumes next month.' };
  }

  const chunks = chunkText(text, extracted.sections).slice(0, MAX_CHUNKS_PER_FILE);
  // The file name goes with each chunk so a chunk from "ECON 210 Problem set 4" carries that context.
  const { vectors, costCents, tokens } = await embedder.embed(chunks.map((c) => `${file.name}\n\n${c.content}`), 'document');
  const documentId = await store.saveDocument(
    { ...base, contentHash: hash, wordCount: words, status: 'indexed', error: null },
    chunks.map((c, i) => ({ ...c, embedding: vectors[i]! })),
  );
  await store.logEvent(owner, 'indexed_file', { chunks: chunks.length, tokens, model: embedder.model }, costCents);
  return { status: 'indexed', documentId, chunks: chunks.length, costCents };
}

/** Turn an ingest failure into a short, text-free reason, and record the file as failed. */
export async function recordFailure(owner: string, sourceId: string, fileId: string, error: unknown, store: Store, accountSub = owner): Promise<string> {
  const reason = error instanceof HttpError ? error.message : 'Could not read this file.';
  const existing = await store.getDocument(owner, fileId);
  if (!existing) {
    await store.saveDocument(
      { owner, accountSub, sourceId, fileId, name: fileId, mimeType: '', link: null, modifiedAt: new Date(0).toISOString(), contentHash: null, wordCount: 0, permissionNote: null, status: 'failed', error: reason },
      [],
    );
  }
  return reason;
}
