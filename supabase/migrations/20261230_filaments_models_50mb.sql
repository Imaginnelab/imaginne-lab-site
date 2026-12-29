-- Filaments and larger 3D models (2026-12-30). Both additive.
--   1. public.filaments: the filament colours the studio really has. Administrators keep the
--      list; buyers who ask for custom colours pick from the active ones (never free text).
--      Names per language (French empty → English), one tone each.
--   2. 3D models up to 50 MB (the project's own limit per file). The site only downloads a model
--      by itself up to 15 MB; a larger one waits for the visitor's tap.
begin;

-- 1. Filaments ----------------------------------------------------------------------------------
create table if not exists public.filaments (
  id uuid primary key default gen_random_uuid(),
  name_pt text not null,
  name_en text not null,
  name_fr text not null default '',
  hex text not null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint filaments_names_check check (
    char_length(btrim(name_pt)) between 1 and 60 and char_length(btrim(name_en)) between 1 and 60
    and char_length(name_fr) <= 60
    and name_pt !~ '[[:cntrl:]]' and name_en !~ '[[:cntrl:]]' and name_fr !~ '[[:cntrl:]]'),
  constraint filaments_hex_check check (hex ~ '^#[0-9A-F]{6}$'),
  constraint filaments_sort_check check (sort_order between 0 and 9999)
);
create unique index if not exists filaments_name_pt_key on public.filaments (lower(btrim(name_pt)));
create index if not exists filaments_order_idx on public.filaments (sort_order, created_at);

create or replace function public.filaments_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists filaments_touch on public.filaments;
create trigger filaments_touch before update on public.filaments
  for each row execute function public.filaments_touch();

-- At most 200 filaments: plenty for a studio, and a bound on what every product page reads.
create or replace function public.filaments_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.filaments) >= 200 then
    raise program_limit_exceeded using message = 'Too many filaments';
  end if;
  return new;
end;
$$;
drop trigger if exists filaments_limit on public.filaments;
create trigger filaments_limit before insert on public.filaments
  for each row execute function public.filaments_limit();

alter table public.filaments enable row level security;
revoke all on public.filaments from public, anon, authenticated;
grant select (id, name_pt, name_en, name_fr, hex, is_active, sort_order) on public.filaments to anon, authenticated;
grant select (created_at, updated_at) on public.filaments to authenticated;
grant insert (name_pt, name_en, name_fr, hex, is_active, sort_order),
  update (name_pt, name_en, name_fr, hex, is_active, sort_order) on public.filaments to authenticated;
grant delete on public.filaments to authenticated;

-- Everybody sees the active filaments; administrators see and change all of them.
drop policy if exists "filaments: active ones are public" on public.filaments;
create policy "filaments: active ones are public" on public.filaments
  for select to anon, authenticated
  using (is_active or (select public.is_admin()));
drop policy if exists "filaments: admin inserts" on public.filaments;
create policy "filaments: admin inserts" on public.filaments
  for insert to authenticated with check ((select public.is_admin()));
drop policy if exists "filaments: admin updates" on public.filaments;
create policy "filaments: admin updates" on public.filaments
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "filaments: admin deletes" on public.filaments;
create policy "filaments: admin deletes" on public.filaments
  for delete to authenticated using ((select public.is_admin()));

-- 2. 3D models up to 50 MB ----------------------------------------------------------------------
update storage.buckets set file_size_limit = 52428800 where id = 'product-models';
alter table public.products drop constraint if exists products_model_bytes_check;
alter table public.products add constraint products_model_bytes_check
  check (model_bytes is null or model_bytes between 1 and 52428800);

notify pgrst, 'reload schema';
commit;
