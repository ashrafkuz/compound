// In-memory ApiStore for tests. Mirrors the cascade rules of the SQL schema.
import type { DocumentRecord, StoredDocument } from './ingest.ts';
import type { AccountRow, ApiStore, MatchStatus } from './router.ts';
import { type Candidate, type MatchRecord, type MatchView, type Snapshot, fileLink } from './check.ts';
import type { Chunk } from './text.ts';
import { DEFAULT_USER_SETTINGS, type Notified, type UserSettings } from './notify.ts';

export class MemoryStore implements ApiStore {
  users = new Map<string, string>();
  sources = new Map<string, string>();
  docs = new Map<string, DocumentRecord & { id: string }>();
  chunks: (Chunk & { embedding: number[]; documentId: string; owner: string; id: string })[] = [];
  events: { owner: string; type: string; props: Record<string, unknown>; cents: number; at: Date }[] = [];
  snapshots = new Map<string, Snapshot & { owner: string; docId: string }>();
  matches: (MatchRecord & { id: string; status: string; createdAt: string; notifiedAt?: Date })[] = [];
  settings = new Map<string, UserSettings>();
  now = () => new Date();
  spend = new Map<string | null, number>();
  accounts = new Map<string, AccountRow>();
  sessions = new Map<string, string>();
  private n = 0;

  async ensureUser(id: string, email: string) { this.users.set(id, email); }
  async ensureDriveSource(owner: string) {
    if (!this.sources.has(owner)) this.sources.set(owner, `src-${owner}`);
    return this.sources.get(owner)!;
  }
  async getDocument(owner: string, fileId: string): Promise<StoredDocument | null> {
    const d = [...this.docs.values()].find((x) => x.owner === owner && x.fileId === fileId);
    return d ? { id: d.id, modifiedAt: d.modifiedAt, contentHash: d.contentHash, status: d.status } : null;
  }
  async saveDocument(doc: DocumentRecord, chunks: (Chunk & { embedding: number[] })[]) {
    const existing = await this.getDocument(doc.owner, doc.fileId);
    const id = existing?.id ?? `doc-${++this.n}`;
    this.docs.set(id, { ...doc, id });
    this.dropChunks((c) => c.documentId === id);
    this.chunks = this.chunks.concat(chunks.map((c) => ({ ...c, documentId: id, owner: doc.owner, id: `chunk-${++this.n}` })));
    return id;
  }
  async touchDocument(id: string, doc: Pick<DocumentRecord, 'accountSub' | 'name' | 'link' | 'modifiedAt' | 'permissionNote'>) {
    const d = this.docs.get(id)!;
    this.docs.set(id, { ...d, ...doc });
  }
  async spendCents(owner: string | null) { return this.spend.get(owner) ?? 0; }
  async logEvent(owner: string, type: string, props: Record<string, unknown>, cents = 0) {
    this.events.push({ owner, type, props, cents, at: this.now() });
  }
  async pruneDocuments(owner: string, fileIds: string[], accountSub?: string) {
    let removed = 0;
    for (const [id, d] of this.docs) {
      if (d.owner === owner && fileIds.includes(d.fileId) && (!accountSub || d.accountSub === accountSub)) {
        this.dropDoc(id);
        removed++;
      }
    }
    return removed;
  }
  async status(owner: string) {
    const counts: Record<string, number> = { indexed: 0, failed: 0, skipped: 0, empty: 0 };
    for (const d of this.docs.values()) if (d.owner === owner) counts[d.status] = (counts[d.status] ?? 0) + 1;
    return counts;
  }
  async deleteUser(owner: string) {
    this.users.delete(owner);
    this.settings.delete(owner);
    this.sources.delete(owner);
    for (const [id, d] of this.docs) if (d.owner === owner) this.dropDoc(id);
    this.events = this.events.filter((e) => e.owner !== owner);
    for (const [k, v] of this.snapshots) if (v.owner === owner) this.snapshots.delete(k);
    this.matches = this.matches.filter((m) => m.owner !== owner);
    for (const [sub, a] of this.accounts) if (a.owner === owner) this.accounts.delete(sub);
    for (const [h, o] of this.sessions) if (o === owner) this.sessions.delete(h);
  }
  async getUserEmail(id: string) { return this.users.get(id) ?? null; }
  async createSession(owner: string, tokenHash: string) { this.sessions.set(tokenHash, owner); }
  async sessionOwner(tokenHash: string) { return this.sessions.get(tokenHash) ?? null; }
  async deleteSession(tokenHash: string) { this.sessions.delete(tokenHash); }
  async getAccount(sub: string) { return this.accounts.get(sub) ?? null; }
  async getAccountSecret(sub: string) {
    const a = this.accounts.get(sub);
    return a ? { refreshTokenEnc: a.refreshTokenEnc } : null;
  }
  async saveAccount(row: AccountRow) { this.accounts.set(row.sub, { ...row }); }
  async markAccountReconnect(sub: string, needsReconnect: boolean) {
    const a = this.accounts.get(sub);
    if (a) a.needsReconnect = needsReconnect;
  }
  async listAccounts(owner: string) { return [...this.accounts.values()].filter((a) => a.owner === owner); }
  async deleteAccount(owner: string, sub: string) {
    for (const [id, d] of this.docs) {
      if (d.owner === owner && d.accountSub === sub) this.dropDoc(id);
    }
    if (this.accounts.get(sub)?.owner === owner) {
      this.accounts.delete(sub);
      for (const [k, v] of this.snapshots) if (v.accountSub === sub) this.snapshots.delete(k);
    }
  }

  // Cascades, as in SQL: a document takes its chunks; a chunk or document takes its matches.
  private dropChunks(pred: (c: MemoryStore['chunks'][number]) => boolean) {
    const gone = new Set(this.chunks.filter(pred).map((c) => c.id));
    this.chunks = this.chunks.filter((c) => !gone.has(c.id));
    this.matches = this.matches.filter((m) => !gone.has(m.chunkId));
  }
  private dropDoc(id: string) {
    this.docs.delete(id);
    this.dropChunks((c) => c.documentId === id);
    this.matches = this.matches.filter((m) => m.documentId !== id);
  }

  async getSnapshot(owner: string, docId: string) {
    const s = this.snapshots.get(`${owner}|${docId}`);
    return s ? { accountSub: s.accountSub, paragraphs: s.paragraphs, wordCount: s.wordCount } : null;
  }
  async saveSnapshot(owner: string, docId: string, snap: Snapshot) {
    this.snapshots.set(`${owner}|${docId}`, { ...snap, owner, docId });
  }
  async matchChunks(owner: string, query: number[], excludeFileId: string, limit: number): Promise<Candidate[]> {
    const cos = (a: number[], b: number[]) => {
      let dot = 0, na = 0, nb = 0;
      a.forEach((x, i) => { dot += x * (b[i] ?? 0); na += x * x; nb += (b[i] ?? 0) ** 2; });
      return na && nb ? dot / Math.sqrt(na * nb) : 0;
    };
    return this.chunks
      .filter((c) => c.owner === owner)
      .map((c) => ({ c, d: this.docs.get(c.documentId)! }))
      .filter(({ d }) => d && d.status === 'indexed' && d.fileId !== excludeFileId)
      .map(({ c, d }) => ({ chunkId: c.id, documentId: d.id, fileId: d.fileId, fileName: d.name, mimeType: d.mimeType, link: d.link, location: c.location, content: c.content, similarity: cos(query, c.embedding) }))
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);
  }
  async matchedDocumentIds(owner: string, docId: string) {
    return this.matches.filter((m) => m.owner === owner && m.docId === docId).map((m) => m.documentId);
  }
  async saveMatch(m: MatchRecord) {
    const id = `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
    this.matches.push({ ...m, id, status: 'new', createdAt: this.now().toISOString() });
    return id;
  }
  async listMatches(owner: string, docId: string, limit: number): Promise<MatchView[]> {
    return this.matches
      .filter((m) => m.owner === owner && m.docId === docId && this.docs.has(m.documentId) && this.chunks.some((c) => c.id === m.chunkId))
      .reverse()
      .slice(0, limit)
      .map((m) => {
        const d = this.docs.get(m.documentId)!;
        return { id: m.id, docId: m.docId, fileName: d.name, fileId: d.fileId, link: fileLink(d.fileId, d.mimeType, d.link), why: m.why, whatTransfers: m.whatTransfers, whatMustChange: m.whatMustChange, evidenceExcerpt: m.evidenceExcerpt, location: m.location, confidence: m.confidence, status: m.status, createdAt: m.createdAt };
      });
  }
  async setMatchStatus(owner: string, id: string, status: MatchStatus) {
    const m = this.matches.find((x) => x.id === id && x.owner === owner);
    if (!m) return false;
    if (m.status !== 'not_useful') m.status = status;
    return true;
  }
  async getSettings(owner: string) { return { ...DEFAULT_USER_SETTINGS, ...this.settings.get(owner) }; }
  async saveSettings(owner: string, s: UserSettings) { this.settings.set(owner, { ...s }); }
  async notifiedSince(owner: string, since: Date): Promise<Notified[]> {
    return this.matches.filter((m) => m.owner === owner && m.notifiedAt && m.notifiedAt >= since).map((m) => ({ docId: m.docId, notifiedAt: m.notifiedAt! }));
  }
  async notUsefulCount(owner: string, fileId: string) {
    return this.matches.filter((m) => m.owner === owner && m.status === 'not_useful' && this.docs.get(m.documentId)?.fileId === fileId).length;
  }
  async markNotified(owner: string, id: string, at: Date) {
    const m = this.matches.find((x) => x.id === id && x.owner === owner);
    if (m) { m.status = 'shown'; m.notifiedAt = at; }
  }
  async countEventsSince(owner: string, type: string, since: Date) {
    return this.events.filter((e) => e.owner === owner && e.type === type && e.at >= since).length;
  }
}
