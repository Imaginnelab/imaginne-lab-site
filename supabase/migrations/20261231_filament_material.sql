-- Filament material (2026-12-29). Additive.
-- The studio prints with three materials: PETG (rigid, top quality), MATTE (matte colours) and PLA
-- (regular colours, the widest palette). The same shade can exist in more than one material, so
-- the Portuguese name is unique per material, not overall. Existing filaments become PLA.
begin;

alter table public.filaments add column if not exists material text not null default 'PLA';
alter table public.filaments drop constraint if exists filaments_material_check;
alter table public.filaments add constraint filaments_material_check check (material in ('PETG', 'MATTE', 'PLA'));

drop index if exists public.filaments_name_pt_key;
create unique index if not exists filaments_name_pt_material_key on public.filaments (lower(btrim(name_pt)), material);

grant select (material) on public.filaments to anon, authenticated;
grant insert (material), update (material) on public.filaments to authenticated;

notify pgrst, 'reload schema';
commit;
