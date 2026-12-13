// Supabase implementation of Store, plus account-level operations. Uses the service role key,
// so every query here filters by owner explicitly.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Chunk } from './text.ts';
import type { DocumentRecord, StoredDocument } from './ingest.ts';
import type { AccountRow, ApiStore } from './router.ts';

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

  async deleteAccount(owner: string, sub: string): Promise<void> {
    this.check(await this.db.from('documents').delete().eq('owner', owner).eq('account_sub', sub));
    this.check(await this.db.from('google_accounts').delete().eq('owner', owner).eq('sub', sub));
  }
}
