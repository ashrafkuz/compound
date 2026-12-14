// Supabase implementation of Store, plus account-level operations. Uses the service role key,
// so every query here filters by owner explicitly.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Chunk } from './text.ts';
import type { DocumentRecord, StoredDocument } from './ingest.ts';
import type { AccountRow, ApiStore, MatchStatus } from './router.ts';
import { type Candidate, type MatchRecord, type MatchView, type Snapshot, fileLink } from './check.ts';
import { type Notified, type UserSettings, settingsFromRow } from './notify.ts';
import type {
  Approval, BriefCheck, ChecklistItem, DocLink, DocumentMeta, FeedbackEntry, ProjectRecord, ProjectRow, RecommendationRecord, RecommendationView, RequirementInput, RequirementRow,
} from './projects.ts';

type Row = Record<string, unknown>;

const PROJECT_COLUMNS = 'id, owner, title, summary, objective, project_type, course, deadline, reuse_rules, brief_kind, brief_doc_id, brief_name, brief_text, details, status, analysis, insight, created_at, updated_at';

function projectFromRow(r: Row): ProjectRow {
  return {
    id: r.id as string,
    owner: r.owner as string,
    title: r.title as string,
    summary: (r.summary as string) ?? '',
    objective: (r.objective as string) ?? '',
    projectType: (r.project_type as string | null) ?? null,
    course: (r.course as string | null) ?? null,
    deadline: (r.deadline as string | null) ?? null,
    reuseRules: (r.reuse_rules as string | null) ?? null,
    briefKind: r.brief_kind as ProjectRow['briefKind'],
    briefDocId: (r.brief_doc_id as string | null) ?? null,
    briefName: (r.brief_name as string | null) ?? null,
    briefText: (r.brief_text as string) ?? '',
    details: { deliverables: [], dependencies: [], evaluationCriteria: [], learningObjectives: [], constraints: [], deadlines: [], evidenceNeeded: [], ...(r.details as object) },
    status: r.status as ProjectRow['status'],
    analysis: { stage: 'understanding', done: 0, total: 0, ...(r.analysis as object) },
    insight: (r.insight as ProjectRow['insight']) ?? null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function projectToRow(p: Partial<Omit<ProjectRecord, 'owner'>>): Row {
  const map: Record<string, string> = {
    title: 'title', summary: 'summary', objective: 'objective', projectType: 'project_type', course: 'course', deadline: 'deadline', reuseRules: 'reuse_rules',
    briefKind: 'brief_kind', briefDocId: 'brief_doc_id', briefName: 'brief_name', briefText: 'brief_text', details: 'details', status: 'status', analysis: 'analysis', insight: 'insight',
  };
  const out: Row = {};
  for (const [k, v] of Object.entries(p)) if (map[k] && v !== undefined) out[map[k]] = v;
  return out;
}

function parseVector(v: unknown): number[] | null {
  if (Array.isArray(v)) return v as number[];
  if (typeof v !== 'string' || !v) return null;
  try {
    return JSON.parse(v) as number[];
  } catch {
    return null;
  }
}

function requirementFromRow(r: Row): RequirementRow {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    position: r.position as number,
    title: r.title as string,
    detail: (r.detail as string) ?? '',
    origin: r.origin as RequirementRow['origin'],
    quote: (r.quote as string | null) ?? null,
    embedding: parseVector(r.embedding),
  };
}

const REC_SELECT = '*, documents(name, file_id, mime_type, link, modified_at), document_chunks(id)';

function recFromRow(r: Row): RecommendationView | null {
  const doc = r.documents as { name: string; file_id: string; mime_type: string; link: string | null; modified_at: string | null } | null;
  // Never return a source reference that does not resolve to a stored file and chunk (spec section 9).
  if (r.document_id && (!doc || !r.document_chunks)) return null;
  return {
    id: r.id as string,
    owner: r.owner as string,
    projectId: r.project_id as string,
    requirementId: r.requirement_id as string,
    documentId: (r.document_id as string | null) ?? null,
    chunkId: (r.chunk_id as string | null) ?? null,
    classification: r.classification as RecommendationView['classification'],
    checkFirst: r.check_first as boolean,
    title: r.title as string,
    explanation: r.explanation as string,
    whatDone: (r.what_done as string | null) ?? null,
    transferable: (r.transferable_components as string[]) ?? [],
    doesNotTransfer: (r.does_not_transfer as string[]) ?? [],
    adaptations: (r.required_adaptations as string[]) ?? [],
    remainingActions: (r.remaining_actions as ChecklistItem[]) ?? [],
    limitations: (r.limitations as string | null) ?? null,
    evidenceExcerpt: (r.evidence_excerpt as string | null) ?? null,
    location: (r.location as string | null) ?? null,
    checks: r.checks && Object.keys(r.checks as object).length ? (r.checks as RecommendationView['checks']) : null,
    transferMap: (r.transfer_map as RecommendationView['transferMap']) ?? [],
    permissionStatus: r.permission_status as RecommendationView['permissionStatus'],
    permissionNote: (r.permission_note as string | null) ?? null,
    learningRisk: r.learning_risk as RecommendationView['learningRisk'],
    freshnessStatus: r.freshness_status as RecommendationView['freshnessStatus'],
    freshnessNote: (r.freshness_note as string | null) ?? null,
    confidence: Number(r.confidence_level),
    effort: {
      baseline: r.baseline_effort_minutes as number,
      retrieval: r.retrieval_effort_minutes as number,
      adaptation: r.adaptation_effort_minutes as number,
      verification: r.verification_effort_minutes as number,
      net: r.estimated_net_effort_avoided as number,
    },
    reviewRequired: r.review_required as boolean,
    approvalStatus: r.approval_status as Approval,
    model: r.model as string,
    createdAt: r.created_at as string,
    decidedAt: (r.decided_at as string | null) ?? null,
    source: doc ? { fileName: doc.name, fileId: doc.file_id, link: fileLink(doc.file_id, doc.mime_type, doc.link), location: (r.location as string | null) ?? null, modifiedAt: doc.modified_at } : null,
  };
}

export class SupabaseStore implements ApiStore {
  constructor(private readonly db: SupabaseClient) {}

  private check<T>(r: { data: T; error: { message: string } | null }): T {
    if (r.error) throw new Error(`Database error: ${r.error.message}`);
    return r.data;
  }

  async ensureUser(id: string, email: string): Promise<void> {
    this.check(await this.db.from('users').upsert({ id, email, last_seen_at: new Date().toISOString() }, { onConflict: 'id' }));
  }

  async ensureDriveSource(owner: string): Promise<string> {
    const row = this.check(
      await this.db
        .from('sources')
        .upsert({ owner, kind: 'drive', scope: 'drive.readonly' }, { onConflict: 'owner,kind', ignoreDuplicates: false })
        .select('id')
        .single(),
    ) as { id: string };
    return row.id;
  }

  async getDocument(owner: string, fileId: string): Promise<StoredDocument | null> {
    const row = this.check(
      await this.db.from('documents').select('id, modified_at, content_hash, status').eq('owner', owner).eq('file_id', fileId).maybeSingle(),
    ) as { id: string; modified_at: string | null; content_hash: string | null; status: string } | null;
    return row ? { id: row.id, modifiedAt: row.modified_at, contentHash: row.content_hash, status: row.status } : null;
  }

  async saveDocument(doc: DocumentRecord, chunks: (Chunk & { embedding: number[] })[]): Promise<string> {
    const row = this.check(
      await this.db
        .from('documents')
        .upsert(
          {
            owner: doc.owner,
            account_sub: doc.accountSub,
            source_id: doc.sourceId,
            file_id: doc.fileId,
            name: doc.name,
            mime_type: doc.mimeType,
            link: doc.link,
            modified_at: doc.modifiedAt,
            content_hash: doc.contentHash,
            word_count: doc.wordCount,
            permission_note: doc.permissionNote,
            status: doc.status,
            error: doc.error,
            indexed_at: new Date().toISOString(),
          },
          { onConflict: 'owner,file_id' },
        )
        .select('id')
        .single(),
    ) as { id: string };

    this.check(await this.db.from('document_chunks').delete().eq('document_id', row.id).eq('owner', doc.owner));
    if (chunks.length) {
      this.check(
        await this.db.from('document_chunks').insert(
          chunks.map((c) => ({
            owner: doc.owner,
            document_id: row.id,
            position: c.position,
            char_start: c.charStart,
            char_end: c.charEnd,
            location: c.location,
            content: c.content,
            embedding: JSON.stringify(c.embedding),
          })),
        ),
      );
    }
    return row.id;
  }

  async touchDocument(id: string, doc: Pick<DocumentRecord, 'accountSub' | 'name' | 'link' | 'modifiedAt' | 'permissionNote'>): Promise<void> {
    this.check(
      await this.db
        .from('documents')
        .update({ account_sub: doc.accountSub, name: doc.name, link: doc.link, modified_at: doc.modifiedAt, permission_note: doc.permissionNote })
        .eq('id', id),
    );
  }

  async spendCents(owner: string | null): Promise<number> {
    const v = this.check(await this.db.rpc('ai_spend_cents', { p_owner: owner }));
    return Number(v ?? 0);
  }

  async logEvent(owner: string, type: string, props: Record<string, unknown>, aiCostCents = 0): Promise<void> {
    this.check(await this.db.from('events').insert({ owner, type, props, ai_cost_cents: aiCostCents }));
  }

  /** Remove documents the student deleted from Drive or moved into an excluded folder. Chunks go with them. */
  async pruneDocuments(owner: string, fileIds: string[], accountSub?: string): Promise<number> {
    if (!fileIds.length) return 0;
    let q = this.db.from('documents').delete().eq('owner', owner).in('file_id', fileIds);
    if (accountSub) q = q.eq('account_sub', accountSub);
    const rows = this.check(await q.select('id')) as unknown[];
    return rows.length;
  }

  async status(owner: string): Promise<{ indexed: number; failed: number; skipped: number; empty: number }> {
    const rows = this.check(await this.db.from('documents').select('status').eq('owner', owner)) as { status: string }[];
    const counts = { indexed: 0, failed: 0, skipped: 0, empty: 0 } as Record<string, number>;
    for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return counts as { indexed: number; failed: number; skipped: number; empty: number };
  }

  /** DELETE /me. Every table references users with ON DELETE CASCADE, so this removes everything. */
  async deleteUser(owner: string): Promise<void> {
    this.check(await this.db.from('users').delete().eq('id', owner));
  }

  async getUserEmail(id: string): Promise<string | null> {
    const row = this.check(await this.db.from('users').select('email').eq('id', id).maybeSingle()) as { email: string } | null;
    return row?.email ?? null;
  }

  // Sessions. Only the SHA-256 of the token is stored.
  async createSession(owner: string, tokenHash: string): Promise<void> {
    this.check(await this.db.from('sessions').insert({ token_hash: tokenHash, owner }));
  }

  async sessionOwner(tokenHash: string): Promise<string | null> {
    const row = this.check(
      await this.db.from('sessions').update({ last_used_at: new Date().toISOString() }).eq('token_hash', tokenHash).select('owner').maybeSingle(),
    ) as { owner: string } | null;
    return row?.owner ?? null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.check(await this.db.from('sessions').delete().eq('token_hash', tokenHash));
  }

  // Linked Google accounts. Refresh tokens are stored encrypted (crypto.ts).
  private toAccount(r: { sub: string; owner: string; email: string; refresh_token_enc: string; scopes: string; needs_reconnect: boolean }): AccountRow {
    return { sub: r.sub, owner: r.owner, email: r.email, refreshTokenEnc: r.refresh_token_enc, scopes: r.scopes, needsReconnect: r.needs_reconnect };
  }

  async getAccount(sub: string): Promise<AccountRow | null> {
    const row = this.check(await this.db.from('google_accounts').select('*').eq('sub', sub).maybeSingle());
    return row ? this.toAccount(row as Parameters<SupabaseStore['toAccount']>[0]) : null;
  }

  async getAccountSecret(sub: string): Promise<{ refreshTokenEnc: string } | null> {
    const a = await this.getAccount(sub);
    return a ? { refreshTokenEnc: a.refreshTokenEnc } : null;
  }

  async saveAccount(a: AccountRow): Promise<void> {
    this.check(
      await this.db.from('google_accounts').upsert(
        { sub: a.sub, owner: a.owner, email: a.email, refresh_token_enc: a.refreshTokenEnc, scopes: a.scopes, needs_reconnect: a.needsReconnect },
        { onConflict: 'sub' },
      ),
    );
  }

  async markAccountReconnect(sub: string, needsReconnect: boolean): Promise<void> {
    this.check(await this.db.from('google_accounts').update({ needs_reconnect: needsReconnect }).eq('sub', sub));
  }

  async listAccounts(owner: string): Promise<AccountRow[]> {
    const rows = this.check(await this.db.from('google_accounts').select('*').eq('owner', owner).order('created_at')) as Parameters<SupabaseStore['toAccount']>[0][];
    return rows.map((r) => this.toAccount(r));
  }

  /** Documents read through the account go (with their chunks and matches); its doc snapshots go by cascade. */
  async deleteAccount(owner: string, sub: string): Promise<void> {
    this.check(await this.db.from('documents').delete().eq('owner', owner).eq('account_sub', sub));
    this.check(await this.db.from('google_accounts').delete().eq('owner', owner).eq('sub', sub));
  }

  // Milestones 3 and 4: snapshots of open docs and doc-level matches.
  async getSnapshot(owner: string, docId: string): Promise<Snapshot | null> {
    const row = this.check(
      await this.db.from('doc_snapshots').select('account_sub, paragraphs, word_count').eq('owner', owner).eq('doc_id', docId).maybeSingle(),
    ) as { account_sub: string; paragraphs: [string, number][]; word_count: number } | null;
    return row ? { accountSub: row.account_sub, paragraphs: row.paragraphs, wordCount: row.word_count } : null;
  }

  async saveSnapshot(owner: string, docId: string, snap: Snapshot): Promise<void> {
    this.check(
      await this.db.from('doc_snapshots').upsert(
        { owner, doc_id: docId, account_sub: snap.accountSub, paragraphs: snap.paragraphs, word_count: snap.wordCount, checked_at: new Date().toISOString() },
        { onConflict: 'owner,doc_id' },
      ),
    );
  }

  async matchChunks(owner: string, query: number[], excludeFileId: string, limit: number): Promise<Candidate[]> {
    const rows = this.check(
      await this.db.rpc('match_chunks', { p_owner: owner, p_query: JSON.stringify(query), p_exclude_file: excludeFileId, p_limit: limit }),
    ) as { chunk_id: string; document_id: string; file_id: string; file_name: string; mime_type: string; link: string | null; location: string | null; content: string; similarity: number }[];
    return (rows ?? []).map((r) => ({
      chunkId: r.chunk_id,
      documentId: r.document_id,
      fileId: r.file_id,
      fileName: r.file_name,
      mimeType: r.mime_type,
      link: r.link,
      location: r.location,
      content: r.content,
      similarity: Number(r.similarity),
    }));
  }

  async matchedDocumentIds(owner: string, docId: string): Promise<string[]> {
    const rows = this.check(await this.db.from('matches').select('document_id').eq('owner', owner).eq('doc_id', docId)) as { document_id: string }[];
    return rows.map((r) => r.document_id);
  }

  async saveMatch(m: MatchRecord): Promise<string> {
    const row = this.check(
      await this.db
        .from('matches')
        .insert({
          owner: m.owner,
          doc_id: m.docId,
          document_id: m.documentId,
          chunk_id: m.chunkId,
          useful: m.useful,
          confidence: m.confidence,
          why: m.why,
          what_transfers: m.whatTransfers,
          what_must_change: m.whatMustChange,
          evidence_excerpt: m.evidenceExcerpt,
          location: m.location,
          model: m.model,
        })
        .select('id')
        .single(),
    ) as { id: string };
    return row.id;
  }

  async listMatches(owner: string, docId: string, limit: number): Promise<MatchView[]> {
    // Inner joins: a match whose past file or evidence chunk is gone is never returned.
    const rows = this.check(
      await this.db
        .from('matches')
        .select('id, doc_id, why, what_transfers, what_must_change, evidence_excerpt, location, confidence, status, created_at, documents!inner(name, file_id, mime_type, link), document_chunks!inner(id)')
        .eq('owner', owner)
        .eq('doc_id', docId)
        .order('created_at', { ascending: false })
        .limit(limit),
    ) as unknown as {
      id: string; doc_id: string; why: string; what_transfers: string; what_must_change: string; evidence_excerpt: string; location: string | null;
      confidence: number; status: string; created_at: string; documents: { name: string; file_id: string; mime_type: string; link: string | null };
    }[];
    return rows.map((r) => ({
      id: r.id,
      docId: r.doc_id,
      fileName: r.documents.name,
      fileId: r.documents.file_id,
      link: fileLink(r.documents.file_id, r.documents.mime_type, r.documents.link),
      why: r.why,
      whatTransfers: r.what_transfers,
      whatMustChange: r.what_must_change,
      evidenceExcerpt: r.evidence_excerpt,
      location: r.location,
      confidence: Number(r.confidence),
      status: r.status,
      createdAt: r.created_at,
    }));
  }

  async setMatchStatus(owner: string, id: string, status: MatchStatus): Promise<boolean> {
    const row = this.check(await this.db.from('matches').select('status').eq('owner', owner).eq('id', id).maybeSingle()) as { status: string } | null;
    if (!row) return false;
    if (row.status === 'not_useful') return true; // the verdict stays
    this.check(await this.db.from('matches').update({ status }).eq('owner', owner).eq('id', id));
    return true;
  }

  // Milestone 6: server-side settings and card limits.
  async getSettings(owner: string): Promise<UserSettings> {
    const row = this.check(await this.db.from('users').select('paused, settings').eq('id', owner).maybeSingle()) as { paused: boolean; settings: unknown } | null;
    return settingsFromRow(row);
  }

  async saveSettings(owner: string, s: UserSettings): Promise<void> {
    this.check(
      await this.db.from('users').update({ paused: s.paused, settings: { quietMode: s.quietMode, excludedFolderIds: s.excludedFolderIds } }).eq('id', owner),
    );
  }

  async notifiedSince(owner: string, since: Date): Promise<Notified[]> {
    const rows = this.check(
      await this.db.from('matches').select('doc_id, notified_at').eq('owner', owner).gte('notified_at', since.toISOString()),
    ) as { doc_id: string; notified_at: string }[];
    return rows.map((r) => ({ docId: r.doc_id, notifiedAt: new Date(r.notified_at) }));
  }

  async notUsefulCount(owner: string, fileId: string): Promise<number> {
    const r = await this.db
      .from('matches')
      .select('id, documents!inner(file_id)', { count: 'exact', head: true })
      .eq('owner', owner)
      .eq('status', 'not_useful')
      .eq('documents.file_id', fileId);
    if (r.error) throw new Error(`Database error: ${r.error.message}`);
    return r.count ?? 0;
  }

  async markNotified(owner: string, id: string, at: Date): Promise<void> {
    this.check(await this.db.from('matches').update({ status: 'shown', notified_at: at.toISOString() }).eq('owner', owner).eq('id', id));
  }

  async countEventsSince(owner: string, type: string, since: Date): Promise<number> {
    const r = await this.db.from('events').select('id', { count: 'exact', head: true }).eq('owner', owner).eq('type', type).gte('created_at', since.toISOString());
    if (r.error) throw new Error(`Database error: ${r.error.message}`);
    return r.count ?? 0;
  }

  // Phase 2: projects, requirements, recommendations, decisions, briefs and linked docs.
  async createProject(p: ProjectRecord): Promise<string> {
    const row = this.check(await this.db.from('projects').insert({ owner: p.owner, ...projectToRow(p) }).select('id').single()) as { id: string };
    return row.id;
  }

  async getProject(owner: string, id: string): Promise<ProjectRow | null> {
    const row = this.check(await this.db.from('projects').select(PROJECT_COLUMNS).eq('owner', owner).eq('id', id).maybeSingle()) as Row | null;
    return row ? projectFromRow(row) : null;
  }

  async listProjects(owner: string): Promise<ProjectRow[]> {
    const rows = this.check(await this.db.from('projects').select(PROJECT_COLUMNS).eq('owner', owner).order('created_at', { ascending: false }).limit(100)) as Row[];
    return rows.map(projectFromRow);
  }

  async updateProject(owner: string, id: string, patch: Partial<Omit<ProjectRecord, 'owner'>>): Promise<void> {
    this.check(await this.db.from('projects').update({ ...projectToRow(patch), updated_at: new Date().toISOString() }).eq('owner', owner).eq('id', id));
  }

  async deleteProject(owner: string, id: string): Promise<boolean> {
    const rows = this.check(await this.db.from('projects').delete().eq('owner', owner).eq('id', id).select('id')) as unknown[];
    return rows.length > 0;
  }

  async listRequirements(owner: string, projectId: string): Promise<RequirementRow[]> {
    const rows = this.check(await this.db.from('requirements').select('id, project_id, position, title, detail, origin, quote, embedding').eq('owner', owner).eq('project_id', projectId).order('position')) as Row[];
    return rows.map(requirementFromRow);
  }

  async getRequirement(owner: string, id: string): Promise<RequirementRow | null> {
    const row = this.check(await this.db.from('requirements').select('id, project_id, position, title, detail, origin, quote, embedding').eq('owner', owner).eq('id', id).maybeSingle()) as Row | null;
    return row ? requirementFromRow(row) : null;
  }

  async replaceRequirements(owner: string, projectId: string, rs: RequirementInput[]): Promise<void> {
    this.check(await this.db.from('requirements').delete().eq('owner', owner).eq('project_id', projectId));
    if (!rs.length) return;
    this.check(await this.db.from('requirements').insert(rs.map((r, i) => ({ owner, project_id: projectId, position: i, title: r.title, detail: r.detail, origin: r.origin, quote: r.quote }))));
  }

  async addRequirement(owner: string, projectId: string, r: RequirementInput): Promise<string> {
    const last = this.check(await this.db.from('requirements').select('position').eq('owner', owner).eq('project_id', projectId).order('position', { ascending: false }).limit(1)) as { position: number }[];
    const row = this.check(
      await this.db.from('requirements').insert({ owner, project_id: projectId, position: (last[0]?.position ?? -1) + 1, title: r.title, detail: r.detail, origin: r.origin, quote: r.quote }).select('id').single(),
    ) as { id: string };
    return row.id;
  }

  async updateRequirement(owner: string, id: string, patch: Partial<RequirementInput> & { embedding?: number[] | null }): Promise<void> {
    const row: Row = {};
    if (patch.title !== undefined) row.title = patch.title;
    if (patch.detail !== undefined) row.detail = patch.detail;
    if (patch.origin !== undefined) row.origin = patch.origin;
    if (patch.quote !== undefined) row.quote = patch.quote;
    if (patch.embedding !== undefined) row.embedding = patch.embedding === null ? null : JSON.stringify(patch.embedding);
    if (Object.keys(row).length) this.check(await this.db.from('requirements').update(row).eq('owner', owner).eq('id', id));
  }

  async deleteRequirement(owner: string, id: string): Promise<boolean> {
    const rows = this.check(await this.db.from('requirements').delete().eq('owner', owner).eq('id', id).select('id')) as unknown[];
    return rows.length > 0;
  }

  async listRecommendations(owner: string, projectId: string): Promise<RecommendationView[]> {
    const rows = this.check(await this.db.from('recommendations').select(REC_SELECT).eq('owner', owner).eq('project_id', projectId)) as Row[];
    return rows.map(recFromRow).filter((r): r is RecommendationView => r !== null);
  }

  async getRecommendation(owner: string, id: string): Promise<RecommendationView | null> {
    const row = this.check(await this.db.from('recommendations').select(REC_SELECT).eq('owner', owner).eq('id', id).maybeSingle()) as Row | null;
    return row ? recFromRow(row) : null;
  }

  async saveRecommendation(r: RecommendationRecord): Promise<string> {
    // One current recommendation per requirement: the old one goes, with its decisions.
    this.check(await this.db.from('recommendations').delete().eq('owner', r.owner).eq('requirement_id', r.requirementId));
    const row = this.check(
      await this.db
        .from('recommendations')
        .insert({
          owner: r.owner,
          project_id: r.projectId,
          requirement_id: r.requirementId,
          document_id: r.documentId,
          chunk_id: r.chunkId,
          classification: r.classification,
          check_first: r.checkFirst,
          title: r.title,
          explanation: r.explanation,
          what_done: r.whatDone,
          transferable_components: r.transferable,
          does_not_transfer: r.doesNotTransfer,
          required_adaptations: r.adaptations,
          remaining_actions: r.remainingActions,
          limitations: r.limitations,
          evidence_excerpt: r.evidenceExcerpt,
          location: r.location,
          checks: r.checks ?? {},
          transfer_map: r.transferMap,
          permission_status: r.permissionStatus,
          permission_note: r.permissionNote,
          learning_risk: r.learningRisk,
          freshness_status: r.freshnessStatus,
          freshness_note: r.freshnessNote,
          confidence_level: r.confidence,
          baseline_effort_minutes: r.effort.baseline,
          retrieval_effort_minutes: r.effort.retrieval,
          adaptation_effort_minutes: r.effort.adaptation,
          verification_effort_minutes: r.effort.verification,
          estimated_net_effort_avoided: r.effort.net,
          review_required: r.reviewRequired,
          approval_status: r.approvalStatus,
          model: r.model,
        })
        .select('id')
        .single(),
    ) as { id: string };
    return row.id;
  }

  async deleteRecommendationFor(owner: string, requirementId: string): Promise<void> {
    this.check(await this.db.from('recommendations').delete().eq('owner', owner).eq('requirement_id', requirementId));
  }

  async setApproval(owner: string, id: string, status: Approval, at: Date): Promise<void> {
    this.check(await this.db.from('recommendations').update({ approval_status: status, decided_at: at.toISOString() }).eq('owner', owner).eq('id', id));
  }

  async saveChecklist(owner: string, id: string, items: ChecklistItem[]): Promise<void> {
    this.check(await this.db.from('recommendations').update({ remaining_actions: items }).eq('owner', owner).eq('id', id));
  }

  async listFeedback(owner: string, recommendationId: string): Promise<FeedbackEntry[]> {
    const rows = this.check(
      await this.db.from('feedback').select('id, action, from_status, to_status, undone').eq('owner', owner).eq('recommendation_id', recommendationId).order('id', { ascending: false }).limit(200),
    ) as { id: number; action: FeedbackEntry['action']; from_status: Approval; to_status: Approval; undone: boolean }[];
    return rows.map((r) => ({ id: String(r.id), action: r.action, fromStatus: r.from_status, toStatus: r.to_status, undone: r.undone }));
  }

  async addFeedback(owner: string, recommendationId: string, f: Omit<FeedbackEntry, 'id' | 'undone'>, undoes?: string): Promise<void> {
    if (undoes) this.check(await this.db.from('feedback').update({ undone: true }).eq('owner', owner).eq('id', Number(undoes)));
    this.check(await this.db.from('feedback').insert({ owner, recommendation_id: recommendationId, action: f.action, from_status: f.fromStatus, to_status: f.toStatus }));
  }

  async setEffortRecord(owner: string, projectId: string, recommendationId: string, minutes: number | null): Promise<void> {
    if (minutes === null) {
      this.check(await this.db.from('effort_records').delete().eq('owner', owner).eq('recommendation_id', recommendationId));
      return;
    }
    this.check(await this.db.from('effort_records').upsert({ owner, project_id: projectId, recommendation_id: recommendationId, estimated_minutes: minutes }, { onConflict: 'recommendation_id' }));
  }

  async avoidDocumentIds(owner: string, requirementId: string): Promise<string[]> {
    const [recs, notUseful] = await Promise.all([
      this.db.from('recommendations').select('requirement_id, document_id').eq('owner', owner).eq('approval_status', 'rejected').not('document_id', 'is', null),
      this.db.from('matches').select('document_id').eq('owner', owner).eq('status', 'not_useful'),
    ]);
    const rejected = this.check(recs) as { requirement_id: string; document_id: string }[];
    const out = new Set<string>();
    const turnedDown = new Map<string, number>();
    for (const r of rejected) {
      if (r.requirement_id === requirementId) out.add(r.document_id);
      turnedDown.set(r.document_id, (turnedDown.get(r.document_id) ?? 0) + 1);
    }
    for (const m of this.check(notUseful) as { document_id: string }[]) turnedDown.set(m.document_id, (turnedDown.get(m.document_id) ?? 0) + 1);
    for (const [d, n] of turnedDown) if (n >= 2) out.add(d);
    return [...out];
  }

  async chunkWindow(owner: string, documentId: string, chunkId: string, radius: number): Promise<{ content: string; location: string | null }[]> {
    const hit = this.check(await this.db.from('document_chunks').select('position').eq('owner', owner).eq('document_id', documentId).eq('id', chunkId).maybeSingle()) as { position: number } | null;
    if (!hit) return [];
    const rows = this.check(
      await this.db.from('document_chunks').select('content, location, position').eq('owner', owner).eq('document_id', documentId)
        .gte('position', hit.position - radius).lte('position', hit.position + radius).order('position'),
    ) as { content: string; location: string | null }[];
    return rows.map((r) => ({ content: r.content, location: r.location }));
  }

  async documentAccounts(owner: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = this.check(await this.db.from('documents').select('id, account_sub').eq('owner', owner).in('id', [...new Set(ids)])) as { id: string; account_sub: string }[];
    return new Map(rows.map((r) => [r.id, r.account_sub]));
  }

  async documentMeta(owner: string, ids: string[]): Promise<DocumentMeta[]> {
    if (!ids.length) return [];
    const rows = this.check(await this.db.from('documents').select('id, modified_at, permission_note').eq('owner', owner).in('id', ids)) as { id: string; modified_at: string | null; permission_note: string | null }[];
    return rows.map((r) => ({ id: r.id, modifiedAt: r.modified_at, permissionNote: r.permission_note }));
  }

  async getBriefCheck(owner: string, docId: string): Promise<BriefCheck | null> {
    const row = this.check(await this.db.from('brief_checks').select('is_brief, confidence, title, status').eq('owner', owner).eq('doc_id', docId).maybeSingle()) as
      | { is_brief: boolean; confidence: number; title: string | null; status: BriefCheck['status'] }
      | null;
    return row ? { isBrief: row.is_brief, confidence: Number(row.confidence), title: row.title, status: row.status } : null;
  }

  async saveBriefCheck(owner: string, docId: string, b: BriefCheck): Promise<void> {
    this.check(
      await this.db.from('brief_checks').upsert({ owner, doc_id: docId, is_brief: b.isBrief, confidence: b.confidence, title: b.title, status: b.status, checked_at: new Date().toISOString() }, { onConflict: 'owner,doc_id' }),
    );
  }

  async setBriefStatus(owner: string, docId: string, status: BriefCheck['status']): Promise<boolean> {
    const rows = this.check(await this.db.from('brief_checks').update({ status }).eq('owner', owner).eq('doc_id', docId).select('doc_id')) as unknown[];
    return rows.length > 0;
  }

  async getDocLink(owner: string, docId: string): Promise<DocLink | null> {
    const row = this.check(await this.db.from('project_docs').select('doc_id, project_id, title, current_requirement_id').eq('owner', owner).eq('doc_id', docId).maybeSingle()) as
      | { doc_id: string; project_id: string; title: string | null; current_requirement_id: string | null }
      | null;
    return row ? { docId: row.doc_id, projectId: row.project_id, title: row.title, currentRequirementId: row.current_requirement_id } : null;
  }

  async listDocLinks(owner: string, projectId: string): Promise<DocLink[]> {
    const rows = this.check(await this.db.from('project_docs').select('doc_id, project_id, title, current_requirement_id').eq('owner', owner).eq('project_id', projectId).order('linked_at')) as {
      doc_id: string; project_id: string; title: string | null; current_requirement_id: string | null;
    }[];
    return rows.map((r) => ({ docId: r.doc_id, projectId: r.project_id, title: r.title, currentRequirementId: r.current_requirement_id }));
  }

  async linkDoc(owner: string, link: DocLink): Promise<void> {
    this.check(
      await this.db.from('project_docs').upsert(
        { owner, doc_id: link.docId, project_id: link.projectId, title: link.title, current_requirement_id: link.currentRequirementId, linked_at: new Date().toISOString(), updated_at: new Date().toISOString() },
        { onConflict: 'owner,doc_id' },
      ),
    );
  }

  async unlinkDoc(owner: string, docId: string): Promise<boolean> {
    const rows = this.check(await this.db.from('project_docs').delete().eq('owner', owner).eq('doc_id', docId).select('doc_id')) as unknown[];
    return rows.length > 0;
  }

  async setCurrentRequirement(owner: string, docId: string, requirementId: string | null): Promise<void> {
    this.check(await this.db.from('project_docs').update({ current_requirement_id: requirementId, updated_at: new Date().toISOString() }).eq('owner', owner).eq('doc_id', docId));
  }
}
