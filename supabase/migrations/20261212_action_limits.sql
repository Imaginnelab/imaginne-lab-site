-- Per-account limits for actions that call paid or rate-limited providers (Stripe Checkout,
-- Canada Post rating). The account comes from the verified JWT (auth.uid()), never from the
-- caller, and the limits live here, so calling the function directly cannot raise them.
begin;

create table if not exists public.action_hits (
  user_id uuid not null,
  action text not null check (action in ('checkout', 'shipping_quote')),
  at timestamptz not null default now()
);
create index if not exists action_hits_lookup_idx on public.action_hits (user_id, action, at desc);
alter table public.action_hits enable row level security;
revoke all on public.action_hits from public, anon, authenticated;

-- true: go ahead (the attempt is counted). false: over the limit, or not signed in.
create or replace function public.take_action_slot(p_action text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_max integer;
  v_window interval := interval '10 minutes';
begin
  if v_user is null then return false; end if;
  v_max := case p_action when 'checkout' then 20 when 'shipping_quote' then 40 else null end;
  if v_max is null then
    raise invalid_parameter_value using message = 'Unknown action';
  end if;
  perform pg_advisory_xact_lock(hashtext('action_hits:' || v_user::text || ':' || p_action));
  if (select count(*) from public.action_hits h
      where h.user_id = v_user and h.action = p_action and h.at > now() - v_window) >= v_max then
    return false;
  end if;
  insert into public.action_hits (user_id, action) values (v_user, p_action);
  -- Keep the table small: this account's attempts older than a day are no longer needed.
  delete from public.action_hits h where h.user_id = v_user and h.at < now() - interval '1 day';
  return true;
end;
$$;
revoke all on function public.take_action_slot(text) from public, anon;
grant execute on function public.take_action_slot(text) to authenticated;

notify pgrst, 'reload schema';
commit;
