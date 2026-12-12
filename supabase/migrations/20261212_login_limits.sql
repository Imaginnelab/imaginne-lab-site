-- Failed sign-in throttling (audit 2026-12-12, SEC-001). The site signs people in from its
-- server, so the auth server sees one network address for everybody: its own per-address limit
-- cannot tell one attacker from all customers. The site counts failures itself, per
-- (e-mail + address) pair and per address, with salted hashes only (no e-mail or IP stored).
-- Keying on the pair, not on the e-mail alone, means a stranger cannot lock someone else out.
-- Only the site's server may call these functions (same token as the contact form, see
-- contact_gate), so nobody can fill the counters directly. Also revokes RPC access to two
-- trigger functions the Security Advisor flagged.
begin;

create table if not exists public.login_failures (
  pair_hash text not null check (pair_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);
create index if not exists login_failures_pair_idx on public.login_failures (pair_hash, at desc);
create index if not exists login_failures_ip_idx on public.login_failures (ip_hash, at desc);
alter table public.login_failures enable row level security;
revoke all on public.login_failures from public, anon, authenticated;

create or replace function public.login_gate_ok(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.contact_gate g
    where g.token_sha256 <> encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex'));
$$;
revoke all on function public.login_gate_ok(text) from public, anon, authenticated;

-- true when this pair has fewer than 5 failures and this address fewer than 30, in 15 minutes.
create or replace function public.login_allowed(p_pair text, p_ip text, p_token text default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if p_pair !~ '^[0-9a-f]{64}$' or p_ip !~ '^[0-9a-f]{64}$' then
    raise invalid_parameter_value using message = 'Invalid key';
  end if;
  return (select count(*) from public.login_failures f where f.pair_hash = p_pair and f.at > now() - interval '15 minutes') < 5
     and (select count(*) from public.login_failures f where f.ip_hash = p_ip and f.at > now() - interval '15 minutes') < 30;
end;
$$;

create or replace function public.note_login_failure(p_pair text, p_ip text, p_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  insert into public.login_failures (pair_hash, ip_hash) values (p_pair, p_ip);
  delete from public.login_failures f where f.at < now() - interval '1 day';
end;
$$;

-- A successful sign-in forgets this pair's failures.
create or replace function public.clear_login_failures(p_pair text, p_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  delete from public.login_failures f where f.pair_hash = p_pair;
end;
$$;

revoke all on function public.login_allowed(text, text, text) from public;
revoke all on function public.note_login_failure(text, text, text) from public;
revoke all on function public.clear_login_failures(text, text) from public;
grant execute on function public.login_allowed(text, text, text) to anon, authenticated;
grant execute on function public.note_login_failure(text, text, text) to anon, authenticated;
grant execute on function public.clear_login_failures(text, text) to anon, authenticated;

-- Trigger functions are never meant to be called through the API.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
  if to_regprocedure('public.imaginelab_sync_auth_user()') is not null then
    revoke execute on function public.imaginelab_sync_auth_user() from public, anon, authenticated;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
