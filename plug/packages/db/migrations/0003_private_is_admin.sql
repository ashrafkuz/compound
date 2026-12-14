-- Move is_admin() out of the API-exposed public schema (Supabase's PostgREST serves public functions
-- at /rest/v1/rpc/*). Policies reference the function by OID, so they keep working after the move.
create schema if not exists plug_private;
grant usage on schema plug_private to anon, authenticated, service_role;
alter function public.is_admin() set schema plug_private;
alter function plug_private.is_admin() set search_path = public;
grant execute on function plug_private.is_admin() to anon, authenticated, service_role;
