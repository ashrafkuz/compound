// In-memory ApiStore for tests. Mirrors the cascade rules of the SQL schema.
import type { DocumentRecord, StoredDocument } from './ingest.ts';
import type { AccountRow, ApiStore } from './router.ts';
import type { Chunk } from './text.ts';

export class MemoryStore implements ApiStore {
  users = new Map<string, string>();
  sources = new Map<string, string>();
  docs = new Map<string, DocumentRecord & { id: string }>();
  chunks: (Chunk & { embedding: number[]; documentId: string; owner: string })[] = [];
  events: { owner: string; type: string; props: Record<string, unknown>; cents: number }[] = [];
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
    this.chunks = this.chunks.filter((c) => c.documentId !== id).concat(chunks.map((c) => ({ ...c, documentId: id, owner: doc.owner })));
    return id;
  }
  async touchDocument(id: string, doc: Pick<DocumentRecord, 'accountSub' | 'name' | 'link' | 'modifiedAt' | 'permissionNote'>) {
    const d = this.docs.get(id)!;
    this.docs.set(id, { ...d, ...doc });
  }
  async spendCents(owner: string | null) { return this.spend.get(owner) ?? 0; }
  async logEvent(owner: string, type: string, props: Record<string, unknown>, cents = 0) {
    this.events.push({ owner, type, props, cents });
  }
  async pruneDocuments(owner: string, fileIds: string[], accountSub?: string) {
    let removed = 0;
    for (const [id, d] of this.docs) {
      if (d.owner === owner && fileIds.includes(d.fileId) && (!accountSub || d.accountSub === accountSub)) {
        this.docs.delete(id);
        this.chunks = this.chunks.filter((c) => c.documentId !== id);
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
    this.sources.delete(owner);
    for (const [id, d] of this.docs) if (d.owner === owner) this.docs.delete(id);
    this.chunks = this.chunks.filter((c) => c.owner !== owner);
    this.events = this.events.filter((e) => e.owner !== owner);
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
      if (d.owner === owner && d.accountSub === sub) {
        this.docs.delete(id);
        this.chunks = this.chunks.filter((c) => c.documentId !== id);
      }
    }
    if (this.accounts.get(sub)?.owner === owner) this.accounts.delete(sub);
  }
}
