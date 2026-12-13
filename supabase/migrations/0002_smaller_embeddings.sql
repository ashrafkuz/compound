-- Smaller embeddings to fit the free database plan (Ashraf's choice, Dec 2026):
-- 512 dimensions instead of 1024, stored as halfvec (2 bytes per number) instead of vector (4 bytes).
-- Existing chunks were embedded at 1024 dimensions and can't be converted, so indexed documents are
-- cleared; the extension re-indexes them (its index state version was bumped at the same time).
truncate table documents cascade;

drop index if exists document_chunks_embedding_idx;
alter table document_chunks drop column embedding;
alter table document_chunks add column embedding halfvec(512) not null;
create index document_chunks_embedding_idx on document_chunks using hnsw (embedding halfvec_cosine_ops);
