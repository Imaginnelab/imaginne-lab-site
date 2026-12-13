-- Order e-mail budget. The store sends through Resend's free plan (100 e-mails a day, 3,000 a
-- month, shared with the account e-mails Supabase Auth sends). Before each order e-mail the
-- site's server takes a slot here; once the window is full nothing more is sent until it frees.
-- Rolling windows (last 24 hours, last 30 days), so a burst across midnight cannot double up.
-- The ceilings are fixed in the function, so even a compromised server token cannot raise them.
-- Account e-mails have their own ceiling in Supabase Auth (rate_limit_email_sent, per hour).
-- Every e-mail that should have gone out and did not (budget used up, provider error, no
-- address...) is recorded as a security event 'email_unsent': the admin dashboard warns about it.
begin;

alter table public.security_events drop constraint if exists security_events_kind_check;
alter table public.security_events add constraint security_events_kind_check check (kind in ('login_throttled', 'webhook_rejected',
  'payment_mismatch', 'oversold', 'refund', 'reservation_failed', 'mfa_enrolled', 'email_unsent'));

create table if not exists public.email_sends (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);
create index if not exists email_sends_at_idx on public.email_sends (at desc);
alter table public.email_sends enable row level security;
revoke all on public.email_sends from public, anon, authenticated;

create or replace function public.take_email_slot(p_daily integer, p_monthly integer, p_token text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if p_daily is null or p_monthly is null or p_daily < 1 or p_daily > 40 or p_monthly < 1 or p_monthly > 1000 then
    raise invalid_parameter_value using message = 'Invalid e-mail budget';
  end if;
  -- One taker at a time, so two webhooks cannot both take the last slot.
  perform pg_advisory_xact_lock(hashtext('public.take_email_slot'));
  delete from public.email_sends s where s.at < now() - interval '40 days';
  if (select count(*) from public.email_sends s where s.at > now() - interval '24 hours') >= p_daily
    or (select count(*) from public.email_sends s where s.at > now() - interval '30 days') >= p_monthly then
    return false;
  end if;
  insert into public.email_sends default values;
  return true;
end;
$$;

revoke all on function public.take_email_slot(integer, integer, text) from public;
grant execute on function public.take_email_slot(integer, integer, text) to anon, authenticated;

commit;
