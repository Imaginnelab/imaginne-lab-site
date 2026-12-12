-- Store integrity (audit 2026-12-12). Five pieces, all decided by the database:
--   1. Administrators must have passed MFA: is_admin() needs a JWT at aal2 (SEC-008, SEC-134).
--      Every admin policy, storage policy and admin RPC goes through is_admin(), so this one
--      function is the gate.
--   2. Stock reservations and decrement (SEC-024, SEC-110, SEC-012, SEC-021): a checkout holds
--      its quantities until the Stripe session expires; a paid session turns the hold into a
--      decrement exactly once; an expired or failed one releases it.
--   3. Refunds are recorded per order, never going down (SEC-017).
--   4. Order edits take a lease shared by every server instance (SEC-016).
--   5. Append-only admin audit trail and security events shown to administrators
--      (SEC-139, SEC-140).
-- Server-only functions require the server token checked by public.login_gate_ok
-- (20261212_login_limits), so nobody can call them straight from the API.
begin;

-- 1. MFA for administrators ------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.is_admin is true);
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- MFA codes are limited per account too: 10 attempts in 10 minutes (the auth server's own
-- limit is per network address, and every request comes from this site's server).
alter table public.action_hits drop constraint if exists action_hits_action_check;
alter table public.action_hits add constraint action_hits_action_check check (action in ('checkout', 'shipping_quote', 'mfa_verify'));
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
  v_max := case p_action when 'checkout' then 20 when 'shipping_quote' then 40 when 'mfa_verify' then 10 else null end;
  if v_max is null then
    raise invalid_parameter_value using message = 'Unknown action';
  end if;
  perform pg_advisory_xact_lock(hashtext('action_hits:' || v_user::text || ':' || p_action));
  if (select count(*) from public.action_hits h
      where h.user_id = v_user and h.action = p_action and h.at > now() - v_window) >= v_max then
    return false;
  end if;
  insert into public.action_hits (user_id, action) values (v_user, p_action);
  delete from public.action_hits h where h.user_id = v_user and h.at < now() - interval '1 day';
  return true;
end;
$$;
revoke all on function public.take_action_slot(text) from public, anon;
grant execute on function public.take_action_slot(text) to authenticated;

-- 2. Security events and admin audit ----------------------------------------------------------
create table if not exists public.security_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('login_throttled', 'webhook_rejected', 'payment_mismatch', 'oversold',
    'refund', 'reservation_failed', 'mfa_enrolled')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 4000)
);
create index if not exists security_events_at_idx on public.security_events (at desc);
alter table public.security_events enable row level security;
revoke all on public.security_events from public, anon, authenticated;
grant select on public.security_events to authenticated;
drop policy if exists "security events: admin reads" on public.security_events;
create policy "security events: admin reads" on public.security_events for select to authenticated using ((select public.is_admin()));

create or replace function public.note_security_event(p_kind text, p_details jsonb default '{}'::jsonb, p_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  insert into public.security_events (kind, details) values (p_kind, coalesce(p_details, '{}'::jsonb));
  delete from public.security_events e where e.at < now() - interval '180 days';
end;
$$;
revoke all on function public.note_security_event(text, jsonb, text) from public;
grant execute on function public.note_security_event(text, jsonb, text) to anon, authenticated;

create table if not exists public.admin_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid not null,
  action text not null check (action ~ '^[a-z_]{3,40}$'),
  target text not null default '' check (char_length(target) <= 200),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 4000)
);
create index if not exists admin_audit_at_idx on public.admin_audit (at desc);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from public, anon, authenticated;
grant select on public.admin_audit to authenticated;
drop policy if exists "admin audit: admin reads" on public.admin_audit;
create policy "admin audit: admin reads" on public.admin_audit for select to authenticated using ((select public.is_admin()));

-- The actor is always the caller: an administrator cannot write in someone else's name, and
-- nobody can change or delete an entry (no update/delete grant, policy or function).
create or replace function public.log_admin_action(p_action text, p_target text default '', p_details jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise insufficient_privilege using message = 'Administrators only';
  end if;
  insert into public.admin_audit (actor, action, target, details)
    values ((select auth.uid()), p_action, coalesce(p_target, ''), coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function public.log_admin_action(text, text, jsonb) from public, anon;
grant execute on function public.log_admin_action(text, text, jsonb) to authenticated;

-- 3. Stock reservations, fulfillment and refunds ---------------------------------------------
create table if not exists public.stock_reservations (
  session_id text not null check (session_id ~ '^cs_(test|live)_[A-Za-z0-9]{1,200}$'),
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 1000),
  expires_at timestamptz not null,
  primary key (session_id, product_id)
);
create index if not exists stock_reservations_product_idx on public.stock_reservations (product_id, expires_at);
alter table public.stock_reservations enable row level security;
revoke all on public.stock_reservations from public, anon, authenticated;

create table if not exists public.fulfilled_orders (
  session_id text primary key check (session_id ~ '^cs_(test|live)_[A-Za-z0-9]{1,200}$'),
  user_id uuid,
  amount_total integer not null check (amount_total >= 0),
  currency text not null check (currency = 'cad'),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  oversold boolean not null default false,
  refunded_cents integer not null default 0 check (refunded_cents >= 0),
  fulfilled_at timestamptz not null default now(),
  refunded_at timestamptz,
  check (refunded_cents <= amount_total)
);
alter table public.fulfilled_orders enable row level security;
revoke all on public.fulfilled_orders from public, anon, authenticated;
grant select on public.fulfilled_orders to authenticated;
drop policy if exists "fulfilled orders: admin reads" on public.fulfilled_orders;
create policy "fulfilled orders: admin reads" on public.fulfilled_orders for select to authenticated using ((select public.is_admin()));

-- Items as [{"product_id": uuid, "quantity": int}], merged per product, in a stable order.
create or replace function public.store_items(p_items jsonb)
returns table (product_id uuid, quantity integer)
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise invalid_parameter_value using message = 'Invalid items';
  end if;
  -- Every element must be valid; a missing field counts as invalid, never as unknown (null).
  if exists (select 1 from jsonb_array_elements(p_items) e
      where not coalesce(case when jsonb_typeof(e) = 'object' and jsonb_typeof(e -> 'quantity') = 'number'
          and (e ->> 'product_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and (e ->> 'quantity') ~ '^[0-9]{1,2}$'
        then (e ->> 'quantity')::integer between 1 and 99 else false end, false)) then
    raise invalid_parameter_value using message = 'Invalid items';
  end if;
  return query select (e ->> 'product_id')::uuid, sum((e ->> 'quantity')::integer)::integer
    from jsonb_array_elements(p_items) e group by 1 order by 1;
end;
$$;
revoke all on function public.store_items(jsonb) from public, anon, authenticated;

-- Holds the quantities of a new checkout session. Products without stock control (null stock)
-- are not held. Returns false, holding nothing, when another hold or the stock leaves too
-- little. Calling it again for the same session (a retried request) changes nothing.
create or replace function public.reserve_stock(p_session text, p_items jsonb, p_expires_at timestamptz, p_token text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
  v_stock integer;
  v_held integer;
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if p_session !~ '^cs_(test|live)_[A-Za-z0-9]{1,200}$' or p_expires_at <= now() or p_expires_at > now() + interval '25 hours' then
    raise invalid_parameter_value using message = 'Invalid reservation';
  end if;
  if exists (select 1 from public.stock_reservations r where r.session_id = p_session)
     or exists (select 1 from public.fulfilled_orders f where f.session_id = p_session) then
    return true;
  end if;
  delete from public.stock_reservations r where r.expires_at < now() - interval '1 day';
  for v_item in select * from public.store_items(p_items) loop
    -- Row lock: two checkouts for the same product are decided one after the other.
    select p.stock_quantity into v_stock from public.products p where p.id = v_item.product_id for update;
    if not found then
      raise invalid_parameter_value using message = 'Unknown product';
    end if;
    if v_stock is null then continue; end if;
    select coalesce(sum(r.quantity), 0) into v_held from public.stock_reservations r
      where r.product_id = v_item.product_id and r.expires_at > now();
    if v_stock - v_held < v_item.quantity then
      delete from public.stock_reservations r where r.session_id = p_session;
      insert into public.security_events (kind, details)
        values ('reservation_failed', jsonb_build_object('product_id', v_item.product_id, 'requested', v_item.quantity));
      return false;
    end if;
    insert into public.stock_reservations (session_id, product_id, quantity, expires_at)
      values (p_session, v_item.product_id, v_item.quantity, p_expires_at);
  end loop;
  return true;
end;
$$;

-- A session that completed but waits for a delayed payment keeps its hold longer.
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
end;
$$;

-- A paid session, exactly once: records the order, removes its hold and takes its quantities
-- from stock. 'duplicate' for a session already recorded (repeated or concurrent events);
-- 'oversold' when stock could not cover it (the order is kept and an alert is raised).
create or replace function public.fulfill_checkout(p_session text, p_user uuid, p_amount integer, p_currency text, p_items jsonb, p_token text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
  v_stock integer;
  v_oversold boolean := false;
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  if p_currency <> 'cad' or p_amount is null or p_amount < 0 then
    raise invalid_parameter_value using message = 'Invalid amount';
  end if;
  insert into public.fulfilled_orders (session_id, user_id, amount_total, currency, items)
    values (p_session, p_user, p_amount, p_currency, p_items)
    on conflict (session_id) do nothing;
  if not found then
    return 'duplicate';
  end if;
  delete from public.stock_reservations r where r.session_id = p_session;
  for v_item in select * from public.store_items(p_items) loop
    select p.stock_quantity into v_stock from public.products p where p.id = v_item.product_id for update;
    if not found or v_stock is null then continue; end if;
    if v_stock < v_item.quantity then
      v_oversold := true;
      insert into public.security_events (kind, details) values ('oversold',
        jsonb_build_object('session_id', p_session, 'product_id', v_item.product_id, 'stock', v_stock, 'sold', v_item.quantity));
    end if;
    update public.products p set stock_quantity = greatest(v_stock - v_item.quantity, 0) where p.id = v_item.product_id;
  end loop;
  if v_oversold then
    update public.fulfilled_orders f set oversold = true where f.session_id = p_session;
    return 'oversold';
  end if;
  return 'fulfilled';
end;
$$;

-- Refunds as Stripe reports them (cumulative amount). Never goes down, so an older event that
-- arrives late changes nothing. 'unknown' when the order was not fulfilled yet: the webhook
-- answers with an error and Stripe sends the event again later.
create or replace function public.record_refund(p_session text, p_refunded_cents integer, p_token text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before integer;
  v_total integer;
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  select f.refunded_cents, f.amount_total into v_before, v_total from public.fulfilled_orders f where f.session_id = p_session for update;
  if not found then
    return 'unknown';
  end if;
  if p_refunded_cents is null or p_refunded_cents < 0 or p_refunded_cents > v_total then
    raise invalid_parameter_value using message = 'Invalid refund';
  end if;
  if p_refunded_cents <= v_before then
    return 'unchanged';
  end if;
  update public.fulfilled_orders f set refunded_cents = p_refunded_cents, refunded_at = now() where f.session_id = p_session;
  insert into public.security_events (kind, details)
    values ('refund', jsonb_build_object('session_id', p_session, 'refunded_cents', p_refunded_cents, 'total', v_total));
  return case when p_refunded_cents = v_total then 'full' else 'partial' end;
end;
$$;

revoke all on function public.reserve_stock(text, jsonb, timestamptz, text) from public;
revoke all on function public.extend_reservation(text, timestamptz, text) from public;
revoke all on function public.release_reservation(text, text) from public;
revoke all on function public.fulfill_checkout(text, uuid, integer, text, jsonb, text) from public;
revoke all on function public.record_refund(text, integer, text) from public;
grant execute on function public.reserve_stock(text, jsonb, timestamptz, text) to anon, authenticated;
grant execute on function public.extend_reservation(text, timestamptz, text) to anon, authenticated;
grant execute on function public.release_reservation(text, text) to anon, authenticated;
grant execute on function public.fulfill_checkout(text, uuid, integer, text, jsonb, text) to anon, authenticated;
grant execute on function public.record_refund(text, integer, text) to anon, authenticated;

-- 4. Order edit lease -------------------------------------------------------------------------
create table if not exists public.order_locks (
  order_id text primary key check (order_id ~ '^cs_(test|live)_[A-Za-z0-9]{1,200}$'),
  holder uuid not null,
  expires_at timestamptz not null
);
alter table public.order_locks enable row level security;
revoke all on public.order_locks from public, anon, authenticated;

-- A lease of 30 seconds for one order, for administrators only. Returns the lease id, or null
-- while another live lease holds the order.
create or replace function public.take_order_lock(p_order text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_holder uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise insufficient_privilege using message = 'Administrators only';
  end if;
  insert into public.order_locks as l (order_id, holder, expires_at)
    values (p_order, v_holder, now() + interval '30 seconds')
    on conflict (order_id) do update set holder = excluded.holder, expires_at = excluded.expires_at
      where l.expires_at < now();
  if not found then
    return null;
  end if;
  return v_holder;
end;
$$;

create or replace function public.release_order_lock(p_order text, p_holder uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise insufficient_privilege using message = 'Administrators only';
  end if;
  delete from public.order_locks l where l.order_id = p_order and l.holder = p_holder;
end;
$$;
revoke all on function public.take_order_lock(text) from public, anon;
revoke all on function public.release_order_lock(text, uuid) from public, anon;
grant execute on function public.take_order_lock(text) to authenticated;
grant execute on function public.release_order_lock(text, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
