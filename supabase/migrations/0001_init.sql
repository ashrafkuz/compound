-- Compound, milestone 2: users, sources, documents, chunks, events.
-- Every table has row-level security on and NO policies: only the api Edge Function, which uses the
-- service role and checks the caller's Google token, can read or write. The owner of every row is the
-- Google account ID ("sub").

create extension if not exists vector;

create table users (
  id text primary key,                 -- Google account ID
  email text not null,
  settings jsonb not null default '{}'::jsonb,
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table sources (
  id uuid primary key default gen_random_uuid(),
  owner text not null references users(id) on delete cascade,
  kind text not null check (kind in ('drive', 'upload')),
  scope text not null,                 -- e.g. drive.readonly
  excluded_folders text[] not null default '{}',
  sync_status text not null default 'idle',
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (owner, kind)
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  owner text not null references users(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  file_id text not null,
  name text not null,
  mime_type text not null,
  link text,
  modified_at timestamptz,
  content_hash text,
  word_count integer not null default 0,
  permission_note text,
  status text not null default 'indexed' check (status in ('indexed', 'empty', 'failed', 'skipped')),
  error text,                          -- short reason, never document text
  indexed_at timestamptz not null default now(),
  unique (owner, file_id)
);
create index documents_owner_idx on documents (owner);

-- 1024 dimensions: Voyage's default output size.
create table document_chunks (
  id uuid primary key default gen_random_uuid(),
  owner text not null references users(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  position integer not null,           -- chunk number within the file, from 0
  char_start integer not null,
  char_end integer not null,
  location text,                       -- "Page 3", "Slide 2", or null
  content text not null,
  embedding vector(1024) not null
);
create index document_chunks_owner_idx on document_chunks (owner);
create index document_chunks_document_idx on document_chunks (document_id);
create index document_chunks_embedding_idx on document_chunks using hnsw (embedding vector_cosine_ops);

-- Trial logging (spec section 16). props never holds document text.
create table events (
  id bigint generated always as identity primary key,
  owner text references users(id) on delete cascade,
  type text not null,
  props jsonb not null default '{}'::jsonb,
  ai_cost_cents numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index events_owner_time_idx on events (owner, created_at);
create index events_type_time_idx on events (type, created_at);

alter table users enable row level security;
alter table sources enable row level security;
alter table documents enable row level security;
alter table document_chunks enable row level security;
alter table events enable row level security;

-- Spend this calendar month, for the cost guard (spec section 14).
create or replace function ai_spend_cents(p_owner text)
returns numeric language sql stable as $$
  select coalesce(sum(ai_cost_cents), 0) from events
  where created_at >= date_trunc('month', now())
    and (p_owner is null or owner = p_owner);
$$;

-- Access. The project is created without automatic Data API grants, so the public (anon) and
-- signed-in (authenticated) roles can reach none of these tables. Only the service role, used by the
-- api Edge Function after it has checked the caller's Google token, gets access.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on function ai_spend_cents(text) from public, anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function ai_spend_cents(text) to service_role;
