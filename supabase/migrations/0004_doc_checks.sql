-- Milestones 3 and 4: reading the open doc and matching it against past work.

-- The last state of each open doc that Compound checked, used to measure how much new text was
-- written since. Only paragraph hashes and word counts are kept, never the doc's text.
create table doc_snapshots (
  owner text not null references users(id) on delete cascade,
  doc_id text not null,                -- Google Doc file ID
  account_sub text not null references google_accounts(sub) on delete cascade, -- account that can read it
  paragraphs jsonb not null,           -- [[hash, words], ...] in document order
  word_count integer not null,
  checked_at timestamptz not null default now(),
  primary key (owner, doc_id)
);

-- Doc-level recommendations (spec section 9, Phase 1 subset: no project or requirement yet).
create table matches (
  id uuid primary key default gen_random_uuid(),
  owner text not null references users(id) on delete cascade,
  doc_id text not null,                -- the doc being written
  document_id uuid not null references documents(id) on delete cascade,      -- the past work
  chunk_id uuid not null references document_chunks(id) on delete cascade,  -- where the evidence is
  useful boolean not null,
  confidence numeric(4, 3) not null check (confidence >= 0 and confidence <= 1),
  why text not null,
  what_transfers text not null,
  what_must_change text not null,
  evidence_excerpt text not null,      -- a real passage of the stored chunk, at most 600 characters
  location text,
  model text not null,
  status text not null default 'new' check (status in ('new', 'shown', 'not_useful', 'dismissed', 'opened')),
  created_at timestamptz not null default now()
);
create index matches_owner_doc_idx on matches (owner, doc_id, created_at desc);

-- Nearest chunks of one user's indexed files. Iterative index scans keep the filters from starving
-- the result when many users share the index (pgvector 0.8). The open doc is usually indexed too and
-- its own chunks are the closest of all, so it is excluded inside the scan, not after it.
create or replace function match_chunks(p_owner text, p_query halfvec(512), p_exclude_file text, p_limit int)
returns table (
  chunk_id uuid, document_id uuid, file_id text, file_name text, mime_type text, link text,
  location text, content text, similarity double precision
)
language plpgsql stable
set search_path = public, extensions
as $$
begin
  -- Set per call (a function-level SET of this pgvector option needs superuser on Supabase).
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  return query
  with nearest as materialized (
    select c.id, c.document_id, c.location, c.content, c.embedding <=> p_query as distance
    from document_chunks c
    where c.owner = p_owner
      and c.document_id not in (select x.id from documents x where x.owner = p_owner and x.file_id = coalesce(p_exclude_file, ''))
    order by c.embedding <=> p_query
    limit least(greatest(p_limit, 1), 50) * 2
  )
  select n.id, d.id, d.file_id, d.name, d.mime_type, d.link, n.location, n.content, (1 - n.distance)::double precision
  from nearest n join documents d on d.id = n.document_id
  where d.owner = p_owner and d.status = 'indexed' and d.file_id <> coalesce(p_exclude_file, '')
  order by n.distance
  limit least(greatest(p_limit, 1), 50);
end;
$$;

-- Same access rules as 0001: RLS on with no policies; only the service role (the api function) reads or writes.
alter table doc_snapshots enable row level security;
alter table matches enable row level security;
revoke all on doc_snapshots, matches from anon, authenticated;
grant select, insert, update, delete on doc_snapshots, matches to service_role;
revoke execute on function match_chunks(text, halfvec, text, int) from public, anon, authenticated;
grant execute on function match_chunks(text, halfvec, text, int) to service_role;
