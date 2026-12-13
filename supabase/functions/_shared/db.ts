// Supabase implementation of Store, plus account-level operations. Uses the service role key,
// so every query here filters by owner explicitly.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Chunk } from './text.ts';
import type { DocumentRecord, Store, StoredDocument } from './ingest.ts';

export class SupabaseStore implements Store {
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

  async touchDocument(id: string, doc: Pick<DocumentRecord, 'name' | 'link' | 'modifiedAt' | 'permissionNote'>): Promise<void> {
    this.check(
      await this.db
        .from('documents')
        .update({ name: doc.name, link: doc.link, modified_at: doc.modifiedAt, permission_note: doc.permissionNote })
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
  async pruneDocuments(owner: string, fileIds: string[]): Promise<number> {
    if (!fileIds.length) return 0;
    const rows = this.check(await this.db.from('documents').delete().eq('owner', owner).in('file_id', fileIds).select('id')) as unknown[];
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
}
