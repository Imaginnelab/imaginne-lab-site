-- Who is an administrator is the profile flag public.users.is_admin (read by is_admin()). The
-- table and its permissions predate this folder; this pins them, exactly as they are in
-- production (checked 2026-12-13), so no later change can let a customer promote themselves:
-- a signed-in person reads their own row and may change only their display name. The flag is
-- set by the project owner in the database, never through the API.
begin;

alter table public.users enable row level security;
revoke all on public.users from public, anon, authenticated;
grant select on public.users to authenticated;
grant update (full_name) on public.users to authenticated;

commit;
