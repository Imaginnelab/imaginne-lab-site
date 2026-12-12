-- The second factor for administrators becomes a choice (decision of 13/12/2026): off by
-- default, switched on in admin → Security. While it is off, an administrator is the profile
-- flag alone; while it is on, the session must also be at aal2. Every admin policy, storage
-- policy and admin RPC still goes through is_admin(), so the switch applies everywhere at once.
begin;

alter table public.site_settings add column if not exists admin_mfa_required boolean not null default false;
-- Readable like maintenance_mode (the pages need to know); written only through the function below.
grant select (admin_mfa_required) on public.site_settings to anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.users u where u.id = (select auth.uid()) and u.is_admin is true)
    and (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
      or not coalesce((select s.admin_mfa_required from public.site_settings s where s.id), true));
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Switches the requirement. Turning it on needs a session at aal2: whoever turns it on has a
-- working authenticator. Each change goes to the admin audit trail.
create or replace function public.set_admin_mfa_required(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_on is null then
    raise invalid_parameter_value using message = 'Invalid value';
  end if;
  if not public.is_admin() then
    raise insufficient_privilege using message = 'Administrators only';
  end if;
  if p_on and coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2' then
    raise insufficient_privilege using message = 'Second factor required to turn this on';
  end if;
  update public.site_settings s set admin_mfa_required = p_on where s.id;
  insert into public.admin_audit (actor, action, target, details)
    values ((select auth.uid()), 'mfa_policy', 'site', jsonb_build_object('required', p_on));
  return p_on;
end;
$$;
revoke all on function public.set_admin_mfa_required(boolean) from public, anon;
grant execute on function public.set_admin_mfa_required(boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
