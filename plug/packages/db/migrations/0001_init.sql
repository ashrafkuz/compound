-- Plug schema v1. Works on local Postgres and on Supabase.
-- RLS: every student-owned table is readable/writable only by its owner (auth.uid()).
-- The app sets role + request.jwt.claims per transaction (see src/client.ts withUser), the same
-- mechanism Supabase uses, so policies are enforced identically everywhere.

create extension if not exists pgcrypto;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;
do $do$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth' and p.proname = 'uid') then
    execute $f$create function auth.uid() returns uuid language sql stable as $b$
      select nullif(coalesce(current_setting('request.jwt.claim.sub', true), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid
    $b$$f$;
  end if;
end $do$;
grant usage on schema auth to anon, authenticated, service_role;



-- ---------- identity ----------
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  email_verified_edu boolean not null default false,
  role text not null default 'student' check (role in ('student','admin','sponsor_admin')),
  handle text unique,
  auto_submit_enabled boolean not null default false,
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table auth_tokens (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table student_profiles (
  user_id uuid primary key references users(id) on delete cascade,
  first_name text, last_name text, preferred_name text,
  phone_enc text,
  school text, class_year int, grad_month int, grad_year int,
  majors text[] not null default '{}', minors text[] not null default '{}',
  gpa numeric(3,2), gpa_share_mode text not null default 'if_asked',
  location_city text, relocate boolean not null default true, preferred_cities text[] not null default '{}',
  links jsonb not null default '{}', timezone text not null default 'America/Los_Angeles',
  onboarding_step int not null default 0, onboarding_completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table work_authorization (
  user_id uuid primary key references users(id) on delete cascade,
  data_enc text not null,  -- encrypted WorkAuthorization json
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table eligibility_private (
  user_id uuid primary key references users(id) on delete cascade,
  data_enc text not null,  -- encrypted EligibilityPrivate json
  updated_at timestamptz not null default now()
);

create table resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  storage_path text not null, filename text not null, mime text,
  parsed jsonb, is_master boolean not null default true, variant_of uuid references resumes(id) on delete cascade,
  track text, approved_at timestamptz, created_at timestamptz not null default now()
);

create table writing_samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null default 'sample', -- sample | interview_why_industry | interview_led | interview_proud
  text text not null, source_filename text,
  created_at timestamptz not null default now()
);

create table voice_profiles (
  user_id uuid primary key references users(id) on delete cascade,
  profile jsonb not null, version int not null default 1, updated_at timestamptz not null default now()
);

create table preferences (
  user_id uuid primary key references users(id) on delete cascade,
  industries text[] not null default '{}', program_types text[] not null default '{}',
  priority_firms text[] not null default '{}', excluded_firms text[] not null default '{}',
  autopilot_level int not null default 1 check (autopilot_level between 0 and 3),
  run_frequency text not null default 'daily', max_submissions_per_run int not null default 15,
  digest_channel text not null default 'email', digest_time text not null default '07:30',
  quiet_until date, show_low_fit boolean not null default false, always_review_essays boolean not null default false,
  sms_opt_in_at timestamptz, sms_consent_text text,
  updated_at timestamptz not null default now()
);

create table consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null, -- autopilot_level | sms | terms
  value text not null, version text not null, text text not null,
  created_at timestamptz not null default now()
);

-- ---------- catalog ----------
create table firms (
  id uuid primary key default gen_random_uuid(),
  name text not null, slug text not null unique, domains text[] not null default '{}',
  ats_type text, ats_board text, careers_url text, created_at timestamptz not null default now()
);

create table firm_rules (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms(id) on delete cascade,
  cycle text not null, max_apps_per_candidate int, max_roles_per_cycle int, notes text, source_url text, verified_at timestamptz,
  unique (firm_id, cycle)
);

create table sources (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ats_api','registry','page','community_list','scholarship','user_submitted')),
  name text not null, config jsonb not null default '{}', firm_id uuid references firms(id) on delete set null,
  active boolean not null default true, last_run_at timestamptz, last_status text, last_error text, last_count int,
  created_at timestamptz not null default now()
);

create table programs (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms(id) on delete cascade,
  program_key text not null, -- stable across cycles: firm slug + normalized title
  title text not null, program_type text not null, track text,
  locations text[] not null default '{}', class_years int[] not null default '{}', grad_window jsonb,
  eligibility_groups text[] not null default '{}', work_auth_rule text not null default 'unknown',
  opens_at timestamptz, closes_at timestamptz, rolling boolean not null default false,
  apply_url text not null, ats_type text not null default 'other', requisition_id text, comp text, description text,
  source_id uuid references sources(id) on delete set null, extracted_at timestamptz not null default now(),
  confidence numeric not null default 1, found_first boolean not null default false,
  status text not null default 'draft' check (status in ('draft','live','closed')),
  content_hash text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (firm_id, apply_url)
);
create index programs_status_idx on programs(status);
create index programs_key_idx on programs(program_key);

create table program_cycles (
  id uuid primary key default gen_random_uuid(),
  program_key text not null, cycle text not null, opened_at timestamptz, closed_at timestamptz,
  unique (program_key, cycle)
);

create table qa_items (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references programs(id) on delete cascade,
  reason text not null, diff jsonb, status text not null default 'open' check (status in ('open','approved','rejected')),
  reviewed_by uuid references users(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);

create table community_listings (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references sources(id) on delete cascade,
  firm_name text not null, title text not null, url text, first_seen_at timestamptz not null default now(),
  unique (source_id, firm_name, title)
);

-- ---------- per student ----------
create table matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  program_id uuid not null references programs(id) on delete cascade,
  fit int not null, reason text not null, hidden boolean not null default false, unknowns text[] not null default '{}',
  priority numeric not null default 0, input_hash text, viewed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id, program_id)
);

create table answer_bank (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  question_text text not null, question_hash text not null, question_type text, answer_text text not null,
  firm_id uuid references firms(id) on delete set null, approved_at timestamptz not null default now(),
  source text not null default 'drafted' check (source in ('drafted','edited','written'))
);

create table applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  program_id uuid not null references programs(id) on delete cascade,
  status text not null default 'found',
  autopilot_level_used int, resume_id uuid references resumes(id) on delete set null,
  submitted_at timestamptz, confirmation jsonb, needs_you_reason text, queue_reasons text[] not null default '{}',
  cap_slot boolean not null default false, fill_plan jsonb, form_schema jsonb, requisition_key text,
  cycle text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id, program_id)
);
create unique index applications_one_submit_per_req on applications(user_id, requisition_key) where status in ('submitting','submitted','assessment','interview','offer','rejected');

create table application_answers (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references applications(id) on delete cascade,
  field_id text, question text not null, question_type text, answer text not null,
  evidence jsonb, fact_check jsonb, lint jsonb, voice_match numeric, edited boolean not null default false,
  original_answer text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references applications(id) on delete cascade,
  kind text not null, payload jsonb not null default '{}', screenshot_path text,
  created_at timestamptz not null default now()
);

create table runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  started_at timestamptz not null default now(), finished_at timestamptz, status text not null default 'running',
  summary jsonb not null default '{}', cost_cents numeric not null default 0, error text
);

create table digests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  sent_at timestamptz not null default now(), channel text not null, payload jsonb not null default '{}', for_date date not null,
  unique (user_id, for_date, channel)
);

create table inbound_emails (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  received_at timestamptz not null default now(), from_addr text, subject text, classification text,
  firm_guess text, role_guess text, application_id uuid references applications(id) on delete set null,
  raw_path text, body_text text, placed boolean not null default false
);

-- ---------- money and growth ----------
create table plans (code text primary key, name text not null, price_cents int not null, season_months int not null, features jsonb not null default '{}');

create table sponsors (
  id uuid primary key default gen_random_uuid(),
  name text not null, kind text not null check (kind in ('club','program','career_center')),
  contact_email text, seats_bought int not null default 0, seats_used int not null default 0, code text not null unique,
  created_at timestamptz not null default now()
);

create table passes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  plan_code text not null references plans(code), starts_at timestamptz not null, ends_at timestamptz not null,
  stripe_payment_id text unique, stripe_session_id text unique, sponsor_id uuid references sponsors(id), promo text,
  refunded_at timestamptz, created_at timestamptz not null default now()
);

create table referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid references users(id) on delete set null,
  code text not null, referred_user_id uuid references users(id) on delete cascade,
  source text not null check (source in ('creator','ambassador','friend')), utm jsonb not null default '{}',
  activated_at timestamptz, rewarded_at timestamptz, created_at timestamptz not null default now()
);

create table referral_codes (
  code text primary key, owner_id uuid references users(id) on delete cascade,
  kind text not null check (kind in ('creator','ambassador','friend')), label text, created_at timestamptz not null default now()
);

-- ---------- ops ----------
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor text not null, action text not null, target text, payload jsonb not null default '{}', created_at timestamptz not null default now()
);

create table kill_switches (
  scope text not null check (scope in ('global','ats','firm','user')), key text not null,
  enabled boolean not null default false, set_by text, set_at timestamptz not null default now(),
  primary key (scope, key)
);

create table deletion_requests (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, email text not null,
  requested_at timestamptz not null default now(), completed_at timestamptz
);

create table blobs (
  bucket text not null, path text not null, content_type text, data bytea not null,
  created_at timestamptz not null default now(), primary key (bucket, path)
);

-- ---------- RLS ----------
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
$$;

do $$
declare t text;
begin
  foreach t in array array['student_profiles','work_authorization','eligibility_private','resumes','writing_samples','voice_profiles',
    'preferences','consents','matches','answer_bank','applications','runs','digests','inbound_emails','passes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

alter table users enable row level security;
create policy own_user on users for select to authenticated using (id = auth.uid() or public.is_admin());
create policy own_user_update on users for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

alter table application_answers enable row level security;
create policy own_answers on application_answers for all to authenticated
  using (exists (select 1 from applications a where a.id = application_id and (a.user_id = auth.uid() or public.is_admin())))
  with check (exists (select 1 from applications a where a.id = application_id and a.user_id = auth.uid()));
alter table application_events enable row level security;
create policy own_events on application_events for all to authenticated
  using (exists (select 1 from applications a where a.id = application_id and (a.user_id = auth.uid() or public.is_admin())))
  with check (exists (select 1 from applications a where a.id = application_id and a.user_id = auth.uid()));

-- catalog is world-readable when live, admin-writable
do $$
declare t text;
begin
  foreach t in array array['firms','firm_rules','program_cycles','plans'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy read_all on %I for select to authenticated, anon using (true)', t);
    execute format('create policy admin_write on %I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
  foreach t in array array['sources','qa_items','community_listings','audit_log','kill_switches','sponsors','referral_codes','referrals','auth_tokens','deletion_requests','blobs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;
alter table programs enable row level security;
create policy read_live on programs for select to authenticated, anon using (status <> 'draft' or public.is_admin());
create policy admin_write on programs for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant select on firms, firm_rules, programs, program_cycles, plans to anon;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;

insert into kill_switches (scope, key, enabled, set_by) values ('global', '*', false, 'migration') on conflict do nothing;
