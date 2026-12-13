-- Delivery addresses a customer keeps for later purchases. Each row belongs to one account:
-- RLS lets the owner read, add, change and remove only their own rows, and nobody else
-- (administrators included) reads them through the API. The checks mirror the checkout's
-- address rules (src/lib/shipping/schema.ts); a trigger keeps at most 10 per account.
begin;

create table if not exists public.saved_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100 and btrim(name) = name),
  line1 text not null check (char_length(line1) between 3 and 150 and btrim(line1) = line1 and line1 ~ '[0-9]'),
  line2 text not null default '' check (char_length(line2) <= 150 and btrim(line2) = line2),
  city text not null check (char_length(city) between 2 and 100 and btrim(city) = city),
  province text not null check (province in ('AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT')),
  postal_code text not null check (postal_code ~ '^[ABCEGHJ-NPRSTVXY][0-9][ABCEGHJ-NPRSTV-Z][0-9][ABCEGHJ-NPRSTV-Z][0-9]$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The postal code must belong to the province (first letter, as Canada Post assigns them).
  constraint saved_addresses_postal_province check (position(left(postal_code, 1) in case province
    when 'AB' then 'T' when 'BC' then 'V' when 'MB' then 'R' when 'NB' then 'E' when 'NL' then 'A' when 'NS' then 'B'
    when 'NT' then 'X' when 'NU' then 'X' when 'ON' then 'KLMNP' when 'PE' then 'C' when 'QC' then 'GHJ'
    when 'SK' then 'S' when 'YT' then 'Y' end) > 0)
);
create index if not exists saved_addresses_user_idx on public.saved_addresses (user_id, updated_at desc);

alter table public.saved_addresses enable row level security;
revoke all on public.saved_addresses from public, anon, authenticated;
-- user_id is set by its default (the caller) and can never be written through the API.
grant select (id, name, line1, line2, city, province, postal_code, created_at, updated_at) on public.saved_addresses to authenticated;
grant insert (name, line1, line2, city, province, postal_code) on public.saved_addresses to authenticated;
grant update (name, line1, line2, city, province, postal_code) on public.saved_addresses to authenticated;
grant delete on public.saved_addresses to authenticated;

drop policy if exists "saved addresses: owner reads" on public.saved_addresses;
drop policy if exists "saved addresses: owner adds" on public.saved_addresses;
drop policy if exists "saved addresses: owner changes" on public.saved_addresses;
drop policy if exists "saved addresses: owner removes" on public.saved_addresses;
create policy "saved addresses: owner reads" on public.saved_addresses for select to authenticated
  using (user_id = (select auth.uid()));
create policy "saved addresses: owner adds" on public.saved_addresses for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "saved addresses: owner changes" on public.saved_addresses for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "saved addresses: owner removes" on public.saved_addresses for delete to authenticated
  using (user_id = (select auth.uid()));

-- At most 10 addresses per account, counted under a per-account lock so parallel requests
-- cannot pass the limit together. updated_at is always the server's clock.
create or replace function public.saved_addresses_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.user_id is null then raise insufficient_privilege using message = 'Sign in to save addresses'; end if;
    perform pg_advisory_xact_lock(hashtext('public.saved_addresses'), hashtext(new.user_id::text));
    if (select count(*) from public.saved_addresses where user_id = new.user_id) >= 10 then
      raise program_limit_exceeded using message = 'Too many saved addresses';
    end if;
    new.created_at := now();
  else
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.saved_addresses_guard() from public, anon, authenticated;

drop trigger if exists saved_addresses_guard on public.saved_addresses;
create trigger saved_addresses_guard before insert or update on public.saved_addresses
  for each row execute function public.saved_addresses_guard();

commit;
