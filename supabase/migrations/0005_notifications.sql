-- Milestones 6 and 10: notification limits and the weekly trial report.

-- When the match was shown as a card. Status can move on (opened, dismissed, not_useful), but this
-- stays, so a dismissed card still counts toward the per-doc and per-day limits.
alter table matches add column notified_at timestamptz;
create index matches_owner_notified_idx on matches (owner, notified_at desc) where notified_at is not null;

-- users.settings (from 0001) now holds {"quietMode": bool, "excludedFolderIds": [text]};
-- users.paused holds Pause. Both are written only by the api function.

-- One row per user per week (Monday, UTC) for the trial (spec section 16). Counts and cents only:
-- events never hold document text. security_invoker makes the view obey the caller's own rights,
-- and only the service role may read it.
create view weekly_user_stats with (security_invoker = true) as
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
  coalesce(sum(e.ai_cost_cents), 0)::numeric(12, 4) as ai_cost_cents
from events e
left join users u on u.id = e.owner
where e.owner is not null
group by e.owner, u.email, 3;

revoke all on weekly_user_stats from public, anon, authenticated;
grant select on weekly_user_stats to service_role;
