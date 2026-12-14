// In-memory ApiStore for tests. Mirrors the cascade rules of the SQL schema.
import type { DocumentRecord, StoredDocument } from './ingest.ts';
import type { AccountRow, ApiStore, MatchStatus } from './router.ts';
import { type Candidate, type MatchRecord, type MatchView, type Snapshot, fileLink } from './check.ts';
import type { Chunk } from './text.ts';
import { DEFAULT_USER_SETTINGS, type Notified, type UserSettings } from './notify.ts';
import type {
  Approval, BriefCheck, ChecklistItem, DocLink, DocumentMeta, FeedbackEntry, ProjectRecord, ProjectRow, RecommendationRecord, RecommendationView, RequirementInput, RequirementRow,
} from './projects.ts';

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
  projects = new Map<string, ProjectRow>();
  requirements = new Map<string, RequirementRow & { owner: string }>();
  recs = new Map<string, RecommendationRecord & { id: string; createdAt: string; decidedAt: string | null }>();
  feedback: (FeedbackEntry & { owner: string; recommendationId: string })[] = [];
  efforts = new Map<string, { owner: string; projectId: string; minutes: number }>();
  briefChecks = new Map<string, BriefCheck & { owner: string }>();
  docLinks = new Map<string, DocLink & { owner: string }>();
  private uuid() {
    return `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
  }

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
    for (const [id, p] of this.projects) if (p.owner === owner) await this.deleteProject(owner, id);
    for (const [k, b] of this.briefChecks) if (b.owner === owner) this.briefChecks.delete(k);
    for (const [k, l] of this.docLinks) if (l.owner === owner) this.docLinks.delete(k);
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
    this.dropRecs((r) => r.chunkId !== null && gone.has(r.chunkId));
  }
  private dropRecs(pred: (r: RecommendationRecord & { id: string }) => boolean) {
    for (const [id, r] of this.recs) {
      if (!pred(r)) continue;
      this.recs.delete(id);
      this.efforts.delete(id);
      this.feedback = this.feedback.filter((f) => f.recommendationId !== id);
    }
  }
  private dropDoc(id: string) {
    this.docs.delete(id);
    this.dropChunks((c) => c.documentId === id);
    this.matches = this.matches.filter((m) => m.documentId !== id);
    this.dropRecs((r) => r.documentId === id);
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

  // Phase 2
  async createProject(p: ProjectRecord) {
    const id = this.uuid();
    const at = this.now().toISOString();
    this.projects.set(id, { ...structuredClone(p), id, createdAt: at, updatedAt: at });
    return id;
  }
  async getProject(owner: string, id: string) {
    const p = this.projects.get(id);
    return p && p.owner === owner ? structuredClone(p) : null;
  }
  async listProjects(owner: string) {
    return [...this.projects.values()].filter((p) => p.owner === owner).reverse().map((p) => structuredClone(p));
  }
  async updateProject(owner: string, id: string, patch: Partial<Omit<ProjectRecord, 'owner'>>) {
    const p = this.projects.get(id);
    if (p && p.owner === owner) this.projects.set(id, { ...p, ...structuredClone(patch), updatedAt: this.now().toISOString() });
  }
  async deleteProject(owner: string, id: string) {
    const p = this.projects.get(id);
    if (!p || p.owner !== owner) return false;
    this.projects.delete(id);
    for (const [rid, r] of this.requirements) if (r.projectId === id) this.requirements.delete(rid);
    this.dropRecs((r) => r.projectId === id);
    for (const [k, l] of this.docLinks) if (l.projectId === id) this.docLinks.delete(k);
    return true;
  }
  async listRequirements(owner: string, projectId: string) {
    return [...this.requirements.values()].filter((r) => r.owner === owner && r.projectId === projectId).sort((a, b) => a.position - b.position).map(({ owner: _o, ...r }) => structuredClone(r));
  }
  async getRequirement(owner: string, id: string) {
    const r = this.requirements.get(id);
    if (!r || r.owner !== owner) return null;
    const { owner: _o, ...rest } = r;
    return structuredClone(rest);
  }
  async replaceRequirements(owner: string, projectId: string, rs: RequirementInput[]) {
    for (const [id, r] of this.requirements) if (r.owner === owner && r.projectId === projectId) await this.deleteRequirement(owner, id);
    for (const r of rs) await this.addRequirement(owner, projectId, r);
  }
  async addRequirement(owner: string, projectId: string, r: RequirementInput) {
    const id = this.uuid();
    const position = Math.max(-1, ...[...this.requirements.values()].filter((x) => x.projectId === projectId).map((x) => x.position)) + 1;
    this.requirements.set(id, { ...r, id, owner, projectId, position, embedding: null });
    return id;
  }
  async updateRequirement(owner: string, id: string, patch: Partial<RequirementInput> & { embedding?: number[] | null }) {
    const r = this.requirements.get(id);
    if (r && r.owner === owner) this.requirements.set(id, { ...r, ...patch });
  }
  async deleteRequirement(owner: string, id: string) {
    const r = this.requirements.get(id);
    if (!r || r.owner !== owner) return false;
    this.requirements.delete(id);
    this.dropRecs((x) => x.requirementId === id);
    for (const l of this.docLinks.values()) if (l.currentRequirementId === id) l.currentRequirementId = null;
    return true;
  }
  private view(r: RecommendationRecord & { id: string; createdAt: string; decidedAt: string | null }): RecommendationView | null {
    if (!r.documentId) return { ...structuredClone(r), source: null };
    const d = this.docs.get(r.documentId);
    if (!d || !this.chunks.some((c) => c.id === r.chunkId)) return null;
    return { ...structuredClone(r), source: { fileName: d.name, fileId: d.fileId, link: fileLink(d.fileId, d.mimeType, d.link), location: r.location, modifiedAt: d.modifiedAt } };
  }
  async listRecommendations(owner: string, projectId: string) {
    return [...this.recs.values()].filter((r) => r.owner === owner && r.projectId === projectId).map((r) => this.view(r)).filter((r): r is RecommendationView => r !== null);
  }
  async getRecommendation(owner: string, id: string) {
    const r = this.recs.get(id);
    return r && r.owner === owner ? this.view(r) : null;
  }
  async saveRecommendation(r: RecommendationRecord) {
    this.dropRecs((x) => x.requirementId === r.requirementId);
    const id = this.uuid();
    this.recs.set(id, { ...structuredClone(r), id, createdAt: this.now().toISOString(), decidedAt: null });
    return id;
  }
  async deleteRecommendationFor(owner: string, requirementId: string) {
    this.dropRecs((x) => x.owner === owner && x.requirementId === requirementId);
  }
  async setApproval(owner: string, id: string, status: Approval, at: Date) {
    const r = this.recs.get(id);
    if (r && r.owner === owner) Object.assign(r, { approvalStatus: status, decidedAt: at.toISOString() });
  }
  async saveChecklist(owner: string, id: string, items: ChecklistItem[]) {
    const r = this.recs.get(id);
    if (r && r.owner === owner) r.remainingActions = structuredClone(items);
  }
  async listFeedback(owner: string, recommendationId: string) {
    return this.feedback.filter((f) => f.owner === owner && f.recommendationId === recommendationId).reverse().map(({ owner: _o, recommendationId: _r, ...f }) => ({ ...f }));
  }
  async addFeedback(owner: string, recommendationId: string, f: Omit<FeedbackEntry, 'id' | 'undone'>, undoes?: string) {
    if (undoes) {
      const u = this.feedback.find((x) => x.id === undoes && x.owner === owner);
      if (u) u.undone = true;
    }
    this.feedback.push({ ...f, id: String(++this.n), undone: false, owner, recommendationId });
  }
  async setEffortRecord(owner: string, projectId: string, recommendationId: string, minutes: number | null) {
    if (minutes === null) this.efforts.delete(recommendationId);
    else this.efforts.set(recommendationId, { owner, projectId, minutes });
  }
  async avoidDocumentIds(owner: string, requirementId: string) {
    const out = new Set<string>();
    const turnedDown = new Map<string, number>();
    for (const r of this.recs.values()) {
      if (r.owner !== owner || !r.documentId || r.approvalStatus !== 'rejected') continue;
      if (r.requirementId === requirementId) out.add(r.documentId);
      turnedDown.set(r.documentId, (turnedDown.get(r.documentId) ?? 0) + 1);
    }
    for (const m of this.matches) if (m.owner === owner && m.status === 'not_useful') turnedDown.set(m.documentId, (turnedDown.get(m.documentId) ?? 0) + 1);
    for (const [d, n] of turnedDown) if (n >= 2) out.add(d);
    return [...out];
  }
  async chunkWindow(owner: string, documentId: string, chunkId: string, radius: number) {
    const all = this.chunks.filter((c) => c.owner === owner && c.documentId === documentId).sort((a, b) => a.position - b.position);
    const hit = all.find((c) => c.id === chunkId);
    if (!hit) return [];
    return all.filter((c) => Math.abs(c.position - hit.position) <= radius).map((c) => ({ content: c.content, location: c.location ?? null }));
  }
  async documentAccounts(owner: string, ids: string[]) {
    return new Map([...this.docs.values()].filter((d) => d.owner === owner && ids.includes(d.id)).map((d) => [d.id, d.accountSub]));
  }
  async documentMeta(owner: string, ids: string[]): Promise<DocumentMeta[]> {
    return ids.map((id) => this.docs.get(id)).filter((d) => d && d.owner === owner).map((d) => ({ id: d!.id, modifiedAt: d!.modifiedAt, permissionNote: d!.permissionNote }));
  }
  async getBriefCheck(owner: string, docId: string) {
    const b = this.briefChecks.get(`${owner}|${docId}`);
    if (!b) return null;
    const { owner: _o, ...rest } = b;
    return { ...rest };
  }
  async saveBriefCheck(owner: string, docId: string, b: BriefCheck) {
    this.briefChecks.set(`${owner}|${docId}`, { ...b, owner });
  }
  async setBriefStatus(owner: string, docId: string, status: BriefCheck['status']) {
    const b = this.briefChecks.get(`${owner}|${docId}`);
    if (!b) return false;
    b.status = status;
    return true;
  }
  async getDocLink(owner: string, docId: string) {
    const l = this.docLinks.get(`${owner}|${docId}`);
    if (!l) return null;
    const { owner: _o, ...rest } = l;
    return { ...rest };
  }
  async listDocLinks(owner: string, projectId: string) {
    return [...this.docLinks.values()].filter((l) => l.owner === owner && l.projectId === projectId).map(({ owner: _o, ...l }) => ({ ...l }));
  }
  async linkDoc(owner: string, link: DocLink) {
    this.docLinks.set(`${owner}|${link.docId}`, { ...link, owner });
  }
  async unlinkDoc(owner: string, docId: string) {
    return this.docLinks.delete(`${owner}|${docId}`);
  }
  async setCurrentRequirement(owner: string, docId: string, requirementId: string | null) {
    const l = this.docLinks.get(`${owner}|${docId}`);
    if (l) l.currentRequirementId = requirementId;
  }
}
