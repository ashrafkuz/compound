// Supabase implementation of Store, plus account-level operations. Uses the service role key,
// so every query here filters by owner explicitly.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Chunk } from './text.ts';
import type { DocumentRecord, StoredDocument } from './ingest.ts';
import type { AccountRow, ApiStore, MatchStatus } from './router.ts';
import { type Candidate, type MatchRecord, type MatchView, type Snapshot, fileLink } from './check.ts';
import { type Notified, type UserSettings, settingsFromRow } from './notify.ts';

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
}
