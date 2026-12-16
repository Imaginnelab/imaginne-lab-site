-- Coupons at checkout. Everything that decides money is here, in one transaction per call:
--   * the code is looked up by this server only (server token) for the signed-in account,
--     never listed or read through the API;
--   * attempts are limited per account (10 per 10 minutes, 8 wrong codes per hour) and wrong
--     codes from everybody together (200 per hour), against guessing codes;
--   * the coupon row is locked while a use is held, so max_uses cannot be raced past;
--   * one coupon per checkout (one row per request and per Stripe session) and one use per
--     account and coupon, guaranteed by a unique index, not by a read-then-write;
--   * the discount is computed here from the server's subtotal, and always leaves at least
--     CA$0.50 to pay (Stripe's minimum), so a coupon can never make an order free or negative;
--   * a held use ends with its Stripe session (expired, failed or abandoned) and becomes a
--     real use only when the webhook confirms the payment with the same discount.
-- Reasons are generic for the buyer: an unknown, inactive, expired or used-up code all read
-- "invalid", so the answer does not tell which codes exist.
begin;

-- Attempts, counted with the existing per-account limiter table.
alter table public.action_hits drop constraint if exists action_hits_action_check;
alter table public.action_hits add constraint action_hits_action_check
  check (action in ('checkout', 'shipping_quote', 'mfa_verify', 'coupon_check', 'coupon_miss'));

alter table public.security_events drop constraint if exists security_events_kind_check;
alter table public.security_events add constraint security_events_kind_check check (kind in ('login_throttled', 'webhook_rejected',
  'payment_mismatch', 'oversold', 'refund', 'reservation_failed', 'mfa_enrolled', 'email_unsent', 'coupon_throttled', 'coupon_overused'));

create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  -- Kept when an administrator deletes the coupon; code is the snapshot shown on the order.
  coupon_id uuid references public.coupons (id) on delete set null,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  session_id text unique check (session_id is null or session_id ~ '^cs_(test|live)_[A-Za-z0-9]{1,200}$'),
  stripe_coupon_id text check (stripe_coupon_id is null or stripe_coupon_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  subtotal_cents integer not null check (subtotal_cents between 51 and 99999999),
  discount_cents integer not null check (discount_cents >= 1 and discount_cents <= subtotal_cents - 50),
  status text not null default 'held' check (status in ('held', 'used', 'released')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  unique (user_id, request_id)
);
-- One live or completed use per account and coupon. Released holds do not count.
create unique index if not exists coupon_redemptions_one_per_user
  on public.coupon_redemptions (coupon_id, user_id) where status in ('held', 'used');
create index if not exists coupon_redemptions_coupon_idx on public.coupon_redemptions (coupon_id, status, expires_at);
alter table public.coupon_redemptions enable row level security;
revoke all on public.coupon_redemptions from public, anon, authenticated;
-- Administrators can see who used what; nobody writes through the API.
grant select on public.coupon_redemptions to authenticated;
drop policy if exists "coupon redemptions: admin reads" on public.coupon_redemptions;
create policy "coupon redemptions: admin reads" on public.coupon_redemptions for select to authenticated
  using ((select public.is_admin()));

-- Limits for the signed-in account. Returns false when it must wait; the first refusal of a
-- window is recorded for administrators (admin → Security).
create or replace function public.coupon_attempt_ok(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tries integer;
  v_misses integer;
  v_all_misses integer;
begin
  perform pg_advisory_xact_lock(hashtext('action_hits:' || p_user::text || ':coupon'));
  select count(*) into v_tries from public.action_hits h
    where h.user_id = p_user and h.action = 'coupon_check' and h.at > now() - interval '10 minutes';
  select count(*) into v_misses from public.action_hits h
    where h.user_id = p_user and h.action = 'coupon_miss' and h.at > now() - interval '1 hour';
  select count(*) into v_all_misses from public.action_hits h
    where h.action = 'coupon_miss' and h.at > now() - interval '1 hour';
  if v_tries >= 10 or v_misses >= 8 or v_all_misses >= 200 then
    if not exists (select 1 from public.security_events e where e.kind = 'coupon_throttled'
                   and e.at > now() - interval '1 hour' and e.details ->> 'user_id' = p_user::text) then
      insert into public.security_events (kind, details)
        values ('coupon_throttled', jsonb_build_object('user_id', p_user, 'misses', v_misses, 'all_misses', v_all_misses));
    end if;
    return false;
  end if;
  insert into public.action_hits (user_id, action) values (p_user, 'coupon_check');
  delete from public.action_hits h where h.user_id = p_user and h.at < now() - interval '1 day';
  return true;
end;
$$;
revoke all on function public.coupon_attempt_ok(uuid) from public, anon, authenticated;

-- The discount a coupon gives on a subtotal, or 0 when the coupon cannot be used now. Always
-- leaves CA$0.50 to pay. Percentages round down, in the store's favour.
create or replace function public.coupon_discount(p_coupon public.coupons, p_subtotal integer)
returns integer
language sql
stable
set search_path = ''
as $$
  select case
    when p_coupon.id is null or not p_coupon.is_active or p_subtotal is null or p_subtotal < 51 then 0
    when p_coupon.starts_at is not null and p_coupon.starts_at > now() then 0
    when p_coupon.expires_at is not null and p_coupon.expires_at <= now() then 0
    else greatest(0, least(p_subtotal - 50,
      case p_coupon.discount_type
        when 'percent' then floor(p_subtotal::numeric * p_coupon.percent_off / 100)::integer
        when 'amount' then p_coupon.amount_off_cad_cents
        else 0 end))
  end;
$$;
revoke all on function public.coupon_discount(public.coupons, integer) from public, anon, authenticated;

-- Uses taken: completed ones plus holds that are still live. Call with the coupon row locked.
create or replace function public.coupon_taken(p_coupon uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.coupon_redemptions r
    where r.coupon_id = p_coupon and (r.status = 'used' or (r.status = 'held' and r.expires_at > now()));
$$;
revoke all on function public.coupon_taken(uuid) from public, anon, authenticated;

-- Preview for the checkout page: whether the code works for this account and subtotal, and its
-- discount. Holds nothing; the checkout holds the use (reserve_coupon).
create or replace function public.quote_coupon(p_code text, p_subtotal integer, p_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_coupon public.coupons;
  v_discount integer;
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if v_user is null then
    raise insufficient_privilege using message = 'Sign in required';
  end if;
  if p_subtotal is null or p_subtotal < 1 or p_subtotal > 99999999 then
    raise invalid_parameter_value using message = 'Invalid subtotal';
  end if;
  if not public.coupon_attempt_ok(v_user) then
    return jsonb_build_object('status', 'throttled');
  end if;
  if v_code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' then
    select * into v_coupon from public.coupons c where c.code = v_code;
  end if;
  v_discount := public.coupon_discount(v_coupon, p_subtotal);
  if v_coupon.id is null or v_discount < 1
     or (v_coupon.max_uses is not null and public.coupon_taken(v_coupon.id) >= v_coupon.max_uses) then
    insert into public.action_hits (user_id, action) values (v_user, 'coupon_miss');
    return jsonb_build_object('status', 'invalid');
  end if;
  if exists (select 1 from public.coupon_redemptions r
             where r.coupon_id = v_coupon.id and r.user_id = v_user and r.status = 'used') then
    return jsonb_build_object('status', 'used');
  end if;
  return jsonb_build_object('status', 'ok', 'code', v_coupon.code, 'discount_cents', v_discount);
end;
$$;

-- Holds one use of a coupon for one checkout attempt (p_request), until p_expires_at plus an
-- hour; the webhook releases it as soon as the Stripe session expires or fails. Answers:
--   ok       {redemption_id, code, discount_cents}  (a retried request gets the same hold)
--   busy     {session_id}: this account already has a checkout open with this coupon; the
--            server closes that Stripe session, calls release_coupon_session and tries again
--   invalid / used / throttled
create or replace function public.reserve_coupon(p_code text, p_request uuid, p_subtotal integer, p_expires_at timestamptz, p_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_coupon public.coupons;
  v_discount integer;
  v_held public.coupon_redemptions;
  v_id uuid;
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if v_user is null then
    raise insufficient_privilege using message = 'Sign in required';
  end if;
  if p_request is null or p_subtotal is null or p_subtotal < 1 or p_subtotal > 99999999
     or p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '25 hours' then
    raise invalid_parameter_value using message = 'Invalid coupon request';
  end if;
  -- A retry of the same attempt: the same hold, without spending another attempt.
  select * into v_held from public.coupon_redemptions r where r.user_id = v_user and r.request_id = p_request;
  if found then
    if v_held.status = 'held' and v_held.code = v_code and v_held.subtotal_cents = p_subtotal then
      return jsonb_build_object('status', 'ok', 'redemption_id', v_held.id, 'code', v_held.code, 'discount_cents', v_held.discount_cents,
        'stripe_coupon_id', v_held.stripe_coupon_id);
    end if;
    raise invalid_parameter_value using message = 'Request already used';
  end if;
  if not public.coupon_attempt_ok(v_user) then
    return jsonb_build_object('status', 'throttled');
  end if;
  if v_code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' then
    -- Row lock: holds for the same coupon are decided one after the other.
    select * into v_coupon from public.coupons c where c.code = v_code for update;
  end if;
  v_discount := public.coupon_discount(v_coupon, p_subtotal);
  if v_coupon.id is null or v_discount < 1 then
    insert into public.action_hits (user_id, action) values (v_user, 'coupon_miss');
    return jsonb_build_object('status', 'invalid');
  end if;
  if exists (select 1 from public.coupon_redemptions r
             where r.coupon_id = v_coupon.id and r.user_id = v_user and r.status = 'used') then
    return jsonb_build_object('status', 'used');
  end if;
  -- An earlier attempt of this account with this coupon. With a Stripe session it may still be
  -- paid: the server must close it first. Without one it never reached Stripe and is dropped
  -- (an attempt still in flight then fails to attach its session and closes it).
  select * into v_held from public.coupon_redemptions r
    where r.coupon_id = v_coupon.id and r.user_id = v_user and r.status = 'held' for update;
  if found then
    if v_held.session_id is not null and v_held.expires_at > now() then
      return jsonb_build_object('status', 'busy', 'session_id', v_held.session_id);
    end if;
    update public.coupon_redemptions r set status = 'released' where r.id = v_held.id;
  end if;
  if v_coupon.max_uses is not null and public.coupon_taken(v_coupon.id) >= v_coupon.max_uses then
    insert into public.action_hits (user_id, action) values (v_user, 'coupon_miss');
    return jsonb_build_object('status', 'invalid');
  end if;
  insert into public.coupon_redemptions (coupon_id, code, user_id, request_id, subtotal_cents, discount_cents, expires_at)
    values (v_coupon.id, v_coupon.code, v_user, p_request, p_subtotal, v_discount, p_expires_at + interval '1 hour')
    returning id into v_id;
  return jsonb_build_object('status', 'ok', 'redemption_id', v_id, 'code', v_coupon.code, 'discount_cents', v_discount);
end;
$$;

-- Records the Stripe coupon made for a hold (before the session) and then its session. Only for
-- the account's own live hold; false when the hold is gone (the caller then closes the session).
create or replace function public.attach_coupon_stripe(p_redemption uuid, p_stripe_coupon text, p_token text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if p_stripe_coupon is null or p_stripe_coupon !~ '^[A-Za-z0-9_-]{1,100}$' then
    raise invalid_parameter_value using message = 'Invalid coupon';
  end if;
  update public.coupon_redemptions r set stripe_coupon_id = p_stripe_coupon
    where r.id = p_redemption and r.user_id = (select auth.uid()) and r.status = 'held'
      and (r.stripe_coupon_id is null or r.stripe_coupon_id = p_stripe_coupon);
  return found;
end;
$$;

create or replace function public.attach_coupon_session(p_redemption uuid, p_session text, p_token text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if p_session !~ '^cs_(test|live)_[A-Za-z0-9]{1,200}$' then
    raise invalid_parameter_value using message = 'Invalid session';
  end if;
  update public.coupon_redemptions r set session_id = p_session
    where r.id = p_redemption and r.user_id = (select auth.uid()) and r.status = 'held'
      and r.stripe_coupon_id is not null and (r.session_id is null or r.session_id = p_session);
  return found;
end;
$$;

-- A checkout attempt that failed before payment gives its hold back (own holds only).
create or replace function public.release_coupon_request(p_redemption uuid, p_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  update public.coupon_redemptions r set status = 'released'
    where r.id = p_redemption and r.user_id = (select auth.uid()) and r.status = 'held';
end;
$$;

-- A Stripe session closed by this server (a newer checkout of the same account) gives its hold
-- back. Also run by release_reservation when the webhook reports an expired or failed session.
create or replace function public.release_coupon_session(p_session text, p_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  update public.coupon_redemptions r set status = 'released' where r.session_id = p_session and r.status = 'held';
end;
$$;

-- A paid session: its hold becomes a use, exactly once, if Stripe applied exactly the discount
-- and the Stripe coupon this store held. Answers 'none' (no coupon, no discount), 'confirmed',
-- 'duplicate' (already confirmed) or 'mismatch' (the webhook refuses to fulfil the order).
create or replace function public.confirm_coupon(p_session text, p_discount integer, p_stripe_coupon text, p_token text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.coupon_redemptions;
  v_used integer;
  v_max integer;
  v_late boolean := false;
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  select * into v_row from public.coupon_redemptions r where r.session_id = p_session for update;
  if not found then
    return case when coalesce(p_discount, 0) = 0 and p_stripe_coupon is null then 'none' else 'mismatch' end;
  end if;
  if v_row.discount_cents <> coalesce(p_discount, -1) or v_row.stripe_coupon_id is distinct from p_stripe_coupon then
    return 'mismatch';
  end if;
  if v_row.status = 'used' or v_row.used_at is not null then
    return 'duplicate';
  end if;
  -- Normally 'held'. 'released' only when the payment landed after the hold ended: the buyer
  -- paid, so the use counts anyway and administrators are told if it went past a limit.
  begin
    update public.coupon_redemptions r set status = 'used', used_at = now() where r.id = v_row.id;
  exception when unique_violation then
    -- The same account holds the coupon on another checkout meanwhile: that newer hold gives way.
    v_late := true;
    update public.coupon_redemptions r set status = 'released'
      where r.coupon_id = v_row.coupon_id and r.user_id = v_row.user_id and r.status = 'held' and r.id <> v_row.id;
    begin
      update public.coupon_redemptions r set status = 'used', used_at = now() where r.id = v_row.id;
    exception when unique_violation then
      -- Another payment of this account already used it: both were paid, administrators are told.
      update public.coupon_redemptions r set used_at = now() where r.id = v_row.id;
    end;
  end;
  if v_row.coupon_id is not null then
    update public.coupons c set used_count = c.used_count + 1 where c.id = v_row.coupon_id
      returning c.used_count, c.max_uses into v_used, v_max;
    if v_late or v_row.status = 'released' or (v_max is not null and v_used > v_max) then
      insert into public.security_events (kind, details) values ('coupon_overused',
        jsonb_build_object('session_id', p_session, 'code', v_row.code, 'used', v_used, 'max', v_max));
    end if;
  end if;
  return 'confirmed';
end;
$$;

-- The webhook's existing calls now also extend or release the coupon held by the session.
create or replace function public.extend_reservation(p_session text, p_expires_at timestamptz, p_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if p_expires_at > now() + interval '15 days' then
    raise invalid_parameter_value using message = 'Invalid reservation';
  end if;
  update public.stock_reservations r set expires_at = greatest(r.expires_at, p_expires_at) where r.session_id = p_session;
  update public.coupon_redemptions r set expires_at = greatest(r.expires_at, p_expires_at)
    where r.session_id = p_session and r.status = 'held';
end;
$$;

create or replace function public.release_reservation(p_session text, p_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  delete from public.stock_reservations r where r.session_id = p_session;
  update public.coupon_redemptions r set status = 'released' where r.session_id = p_session and r.status = 'held';
end;
$$;

revoke all on function public.quote_coupon(text, integer, text) from public, anon;
revoke all on function public.reserve_coupon(text, uuid, integer, timestamptz, text) from public, anon;
revoke all on function public.attach_coupon_stripe(uuid, text, text) from public, anon;
revoke all on function public.attach_coupon_session(uuid, text, text) from public, anon;
revoke all on function public.release_coupon_request(uuid, text) from public, anon;
revoke all on function public.release_coupon_session(text, text) from public;
revoke all on function public.confirm_coupon(text, integer, text, text) from public;
-- Coupon checks need a signed-in buyer: not callable by visitors at all (Supabase grants new
-- functions to anon by default, hence the explicit revoke above).
grant execute on function public.quote_coupon(text, integer, text) to authenticated;
grant execute on function public.reserve_coupon(text, uuid, integer, timestamptz, text) to authenticated;
grant execute on function public.attach_coupon_stripe(uuid, text, text) to authenticated;
grant execute on function public.attach_coupon_session(uuid, text, text) to authenticated;
grant execute on function public.release_coupon_request(uuid, text) to authenticated;
-- Webhook calls (no signed-in user): still gated by the server token.
grant execute on function public.release_coupon_session(text, text) to anon, authenticated;
grant execute on function public.confirm_coupon(text, integer, text, text) to anon, authenticated;
revoke all on function public.extend_reservation(text, timestamptz, text) from public;
revoke all on function public.release_reservation(text, text) from public;
grant execute on function public.extend_reservation(text, timestamptz, text) to anon, authenticated;
grant execute on function public.release_reservation(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
