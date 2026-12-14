-- Worker support: per-ATS-domain rate limiting, submission approval, instant alerts.

-- Spacing between submissions to the same employer board (>= 20 s, docs/02 section 6).
create table if not exists ats_rate_limits (
  board_key text primary key,
  last_submit_at timestamptz not null
);

-- Concurrency leases per ATS domain (max 3 live browser sessions per domain). Leases expire so a
-- crashed worker can't hold a slot forever.
create table if not exists ats_session_leases (
  id uuid primary key default gen_random_uuid(),
  domain text not null,
  holder text not null,
  acquired_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists ats_session_leases_domain_idx on ats_session_leases(domain, expires_at);

-- Who approved a submission ("student" tap or "autopilot"); used for firmSeenBefore and the audit.
alter table applications add column if not exists approved_by text;
create index if not exists applications_user_status_idx on applications(user_id, status);

-- Instant alerts are opt-in (docs/01 section 12).
alter table preferences add column if not exists instant_alerts boolean not null default false;

alter table ats_rate_limits enable row level security;
alter table ats_session_leases enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'ats_rate_limits' and policyname = 'admin_all') then
    create policy admin_all on ats_rate_limits for all to authenticated using (public.is_admin()) with check (public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'ats_session_leases' and policyname = 'admin_all') then
    create policy admin_all on ats_session_leases for all to authenticated using (public.is_admin()) with check (public.is_admin());
  end if;
end $$;
grant select, insert, update, delete on ats_rate_limits, ats_session_leases to authenticated, service_role;
