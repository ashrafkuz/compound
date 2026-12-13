-- Phase 2 (milestones 11 to 19): projects built from a brief, requirements, recommendations per
-- requirement, the student's decisions, and working docs linked to a project.
--
-- Same access rules as before: row-level security on with no policies, every row owned by a user and
-- deleted with that user (on delete cascade), and only the service role (the api function) can read
-- or write. Deleting a past file (documents) deletes every recommendation that points at it.
--
-- Known gap: spec section 8 extracts "assets" from documents. There is no asset pipeline yet, so a
-- recommendation's asset is the stored chunk (chunk_id) and its file (document_id).

-- Briefs found while checking an open doc (milestone 11). One row per doc, so a doc is classified once.
create table brief_checks (
  owner text not null references users(id) on delete cascade,
  doc_id text not null,                -- Google Doc file ID
  is_brief boolean not null,
  confidence numeric(4, 3) not null check (confidence >= 0 and confidence <= 1),
  title text,                          -- short name the model gave the brief, not document text
  status text not null default 'new' check (status in ('new', 'offered', 'accepted', 'declined', 'dismissed')),
  checked_at timestamptz not null default now(),
  primary key (owner, doc_id)
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  owner text not null references users(id) on delete cascade,
  title text not null,
  summary text not null default '',
  objective text not null default '',
  project_type text,
  course text,
  deadline date,
  reuse_rules text,                    -- the student's note on what may be reused (course policy)
  brief_kind text not null check (brief_kind in ('doc', 'upload', 'paste', 'description')),
  brief_doc_id text,                   -- the Google Doc the brief came from, when it did
  brief_name text,                     -- file or doc name
  brief_text text not null,            -- extracted text of the brief; uploaded files themselves are never kept
  details jsonb not null default '{}'::jsonb,  -- deliverables, dependencies, criteria, objectives, constraints, deadlines, evidence needed
  status text not null default 'draft' check (status in ('draft', 'analyzing', 'ready')),
  analysis jsonb not null default '{}'::jsonb, -- {stage, done, total} of the analysis sequence (milestone 13)
  insight jsonb,                       -- null unless a strong insight exists
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_owner_idx on projects (owner, created_at desc);

create table requirements (
  id uuid primary key default gen_random_uuid(),
  owner text not null references users(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  position integer not null,
  title text not null,
  detail text not null default '',
  origin text not null check (origin in ('explicit', 'inferred', 'student')),
  quote text,                          -- where an explicit requirement is stated in the brief
  embedding halfvec(512),              -- of title + detail, for retrieval and for knowing which requirement a doc is on
  created_at timestamptz not null default now()
);
create index requirements_project_idx on requirements (project_id, position);
create index requirements_owner_idx on requirements (owner);

-- Spec section 9. One current recommendation per requirement; Reuse and Adapt point at past work.
create table recommendations (
  id uuid primary key default gen_random_uuid(),
  owner text not null references users(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  requirement_id uuid not null references requirements(id) on delete cascade,
  document_id uuid references documents(id) on delete cascade,      -- the past file (null for New work)
  chunk_id uuid references document_chunks(id) on delete cascade,   -- the asset: where the evidence is
  classification text not null check (classification in ('reuse', 'adapt', 'new')),
  check_first boolean not null default false,
  title text not null,
  explanation text not null,           -- why it is useful (or why this is new work)
  what_done text,                      -- what the student already did
  transferable_components jsonb not null default '[]'::jsonb,
  does_not_transfer jsonb not null default '[]'::jsonb,
  required_adaptations jsonb not null default '[]'::jsonb,
  remaining_actions jsonb not null default '[]'::jsonb,  -- the editable checklist: [{id, text, done}]
  limitations text,
  evidence_excerpt text,               -- a real passage of the stored chunk, at most 600 characters
  location text,
  checks jsonb not null default '{}'::jsonb,        -- the six checks: {name: {result, note}}
  transfer_map jsonb not null default '[]'::jsonb,  -- side by side: [{past, current, status}]
  permission_status text not null default 'ok' check (permission_status in ('ok', 'check', 'restricted')),
  permission_note text,
  learning_risk text not null default 'low' check (learning_risk in ('low', 'medium', 'high')),
  freshness_status text not null default 'unknown' check (freshness_status in ('current', 'dated', 'unknown')),
  freshness_note text,
  confidence_level numeric(4, 3) not null check (confidence_level >= 0 and confidence_level <= 1),
  baseline_effort_minutes integer not null default 0,
  retrieval_effort_minutes integer not null default 0,
  adaptation_effort_minutes integer not null default 0,
  verification_effort_minutes integer not null default 0,
  estimated_net_effort_avoided integer not null default 0,
  review_required boolean not null default true,
  approval_status text not null default 'pending' check (approval_status in ('pending', 'accepted', 'rejected')),
  model text not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (requirement_id),
  check ((classification = 'new') = (document_id is null)),
  check ((document_id is null) = (chunk_id is null))
);
create index recommendations_project_idx on recommendations (project_id);
create index recommendations_owner_doc_idx on recommendations (owner, document_id);

-- Every accept, reject and undo, so undo can restore the state before the last decision.
create table feedback (
  id bigint generated always as identity primary key,
  owner text not null references users(id) on delete cascade,
  recommendation_id uuid not null references recommendations(id) on delete cascade,
  action text not null check (action in ('accepted', 'rejected', 'undo')),
  from_status text not null check (from_status in ('pending', 'accepted', 'rejected')),
  to_status text not null check (to_status in ('pending', 'accepted', 'rejected')),
  undone boolean not null default false,
  created_at timestamptz not null default now()
);
create index feedback_rec_idx on feedback (recommendation_id, id desc);

-- Effort counted as avoided: one row per accepted recommendation, removed when it stops being accepted.
-- Estimated minutes only for now; reported_minutes is for the student's own figure (Phase 3).
create table effort_records (
  recommendation_id uuid primary key references recommendations(id) on delete cascade,
  owner text not null references users(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  estimated_minutes integer not null,
  reported_minutes integer,
  created_at timestamptz not null default now()
);
create index effort_records_project_idx on effort_records (project_id);

-- Working docs attached to a project (milestone 18). A doc belongs to at most one project.
create table project_docs (
  owner text not null references users(id) on delete cascade,
  doc_id text not null,
  project_id uuid not null references projects(id) on delete cascade,
  title text,
  current_requirement_id uuid references requirements(id) on delete set null,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, doc_id)
);
create index project_docs_project_idx on project_docs (project_id);

alter table brief_checks enable row level security;
alter table projects enable row level security;
alter table requirements enable row level security;
alter table recommendations enable row level security;
alter table feedback enable row level security;
alter table effort_records enable row level security;
alter table project_docs enable row level security;
revoke all on brief_checks, projects, requirements, recommendations, feedback, effort_records, project_docs from anon, authenticated;
grant select, insert, update, delete on brief_checks, projects, requirements, recommendations, feedback, effort_records, project_docs to service_role;
grant usage, select on sequence feedback_id_seq to service_role;

-- The weekly trial report gains the Phase 2 events. New columns go at the end (create or replace view).
create or replace view weekly_user_stats with (security_invoker = true) as
select
  e.owner,
  u.email,
  (date_trunc('week', e.created_at at time zone 'utc'))::date as week,
  count(*) filter (where e.type = 'installed') as installed,
  count(*) filter (where e.type = 'connected') as connected,
  count(*) filter (where e.type = 'indexed_file') as indexed_files,
  count(*) filter (where e.type = 'check_run') as check_runs,
  count(*) filter (where e.type = 'candidate_found') as candidates_found,
  count(*) filter (where e.type = 'notification_shown') as notifications_shown,
  count(*) filter (where e.type = 'opened') as opened,
  count(*) filter (where e.type = 'not_useful') as not_useful,
  count(*) filter (where e.type = 'dismissed') as dismissed,
  count(*) filter (where e.type = 'paused') as paused,
  coalesce(sum(e.ai_cost_cents), 0)::numeric(12, 4) as ai_cost_cents,
  count(*) filter (where e.type = 'brief_detected') as briefs_detected,
  count(*) filter (where e.type = 'project_created') as projects_created,
  count(*) filter (where e.type = 'recommendation_accepted') as recommendations_accepted,
  count(*) filter (where e.type = 'recommendation_rejected') as recommendations_rejected
from events e
left join users u on u.id = e.owner
where e.owner is not null
group by e.owner, u.email, 3;

revoke all on weekly_user_stats from public, anon, authenticated;
grant select on weekly_user_stats to service_role;
