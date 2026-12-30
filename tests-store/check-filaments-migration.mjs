import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// 20261230_filaments_models_50mb, then 20261231_filament_material, in a full PostgreSQL in memory
// (PGlite). Never connects to the real Supabase backend. Usage: node tests-store/check-filaments-migration.mjs <npm prefix with @electric-sql/pglite>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const migration = await readFile(new URL('../supabase/migrations/20261230_filaments_models_50mb.sql', import.meta.url), 'utf8');
const materials = await readFile(new URL('../supabase/migrations/20261231_filament_material.sql', import.meta.url), 'utf8');
const buyer = '30000000-0000-4000-8000-000000000001';
const as = async (role, { uid = '', admin = false } = {}) => db.exec(`reset role; set test.uid='${uid}'; set test.is_admin='${admin}'; set role ${role}`);
const refused = async (sql, params, pattern) => assert.rejects(db.query(sql, params), pattern);
const insert = 'insert into public.filaments (name_pt, name_en, name_fr, hex, sort_order) values ($1, $2, $3, $4, $5) returning id';

try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.is_admin() returns boolean language sql stable as $$
      select coalesce(current_setting('test.is_admin', true), 'false') = 'true'
    $$;
    grant execute on function public.is_admin() to anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    insert into storage.buckets values ('product-models', 'product-models', true, 15728640, array['model/gltf-binary']);
    -- The model size as 20261007_product_model_bytes left it (an unnamed column check).
    create table public.products (id uuid primary key default gen_random_uuid(),
      model_bytes integer check (model_bytes is null or model_bytes between 1 and 15728640));
  `);
  await db.exec(migration);
  // Applying it again changes nothing and does not fail.
  await db.exec(migration);

  // 50 MB models: the bucket and the column agree.
  assert.equal((await db.query(`select file_size_limit from storage.buckets where id = 'product-models'`)).rows[0].file_size_limit, 52428800);
  await db.query('insert into public.products (model_bytes) values (52428800)');
  await refused('insert into public.products (model_bytes) values (52428801)', [], /products_model_bytes_check/);
  await refused('insert into public.products (model_bytes) values (0)', [], /products_model_bytes_check/);

  // Only an administrator writes.
  await as('anon');
  await refused(insert, ['Azul', 'Blue', '', '#0000FF', 0], /permission denied/);
  await as('authenticated', { uid: buyer });
  await refused(insert, ['Azul', 'Blue', '', '#0000FF', 0], /row-level security/);
  await as('authenticated', { uid: buyer, admin: true });
  const blue = (await db.query(insert, ['Azul', 'Blue', '', '#0000FF', 0])).rows[0].id;
  const grey = (await db.query(insert, ['Cinza', 'Grey', 'Gris', '#808080', 1])).rows[0].id;
  await db.query('update public.filaments set is_active = false where id = $1', [grey]);
  // The database keeps the limits whatever the caller sends.
  for (const [values, pattern] of [
    [['azul ', 'Blue 2', '', '#0000AA', 0], /filaments_name_pt_key/],
    [['Verde', 'Green', '', '#00ff00', 0], /filaments_hex_check/],
    [['Verde', 'Green', '', 'green', 0], /filaments_hex_check/],
    [['Verde', 'x'.repeat(61), '', '#00FF00', 0], /filaments_names_check/],
    [['Ver\nde', 'Green', '', '#00FF00', 0], /filaments_names_check/],
    [[' ', 'Green', '', '#00FF00', 0], /filaments_names_check/],
    [['Verde', 'Green', '', '#00FF00', 10000], /filaments_sort_check/],
  ]) await refused(insert, values, pattern);
  // Dates are the database's own.
  await refused('update public.filaments set created_at = now() where id = $1', [blue], /permission denied/);

  // Everybody sees the active filaments, and only the public columns.
  await as('anon');
  assert.deepEqual((await db.query('select name_pt, hex from public.filaments order by sort_order')).rows, [{ name_pt: 'Azul', hex: '#0000FF' }]);
  await refused('select created_at from public.filaments', [], /permission denied/);
  await as('authenticated', { uid: buyer });
  assert.equal((await db.query('select id from public.filaments')).rows.length, 1);
  assert.equal((await db.query(`update public.filaments set name_pt = 'X' returning id`)).rows.length, 0);
  assert.equal((await db.query('delete from public.filaments returning id')).rows.length, 0);
  await as('authenticated', { uid: buyer, admin: true });
  assert.equal((await db.query('select id from public.filaments')).rows.length, 2);
  const touched = (await db.query(`update public.filaments set name_en = 'Navy' where id = $1 returning updated_at > created_at as later`, [blue])).rows[0];
  assert.ok(touched);
  assert.equal((await db.query('delete from public.filaments where id = $1 returning id', [grey])).rows.length, 1);

  // At most 200.
  await db.exec(`reset role; insert into public.filaments (name_pt, name_en, hex) select 'F' || n, 'F' || n, '#000000' from generate_series(1, 199) n`);
  await as('authenticated', { uid: buyer, admin: true });
  await refused(insert, ['Extra', 'Extra', '', '#FFFFFF', 0], /Too many filaments/);

  console.log('20261230_filaments_models_50mb: all checks passed');

  // Materials. The filaments already registered become PLA; applying it again changes nothing.
  await db.exec(`reset role; delete from public.filaments where name_pt like 'F%'`);
  await db.exec(materials);
  await db.exec(materials);
  assert.deepEqual((await db.query('select name_pt, material from public.filaments')).rows, [{ name_pt: 'Azul', material: 'PLA' }]);
  const withMaterial = 'insert into public.filaments (name_pt, name_en, hex, material) values ($1, $2, $3, $4) returning id';
  await as('authenticated', { uid: buyer, admin: true });
  // The same name in another material is a different filament; in the same material it is not.
  const petg = (await db.query(withMaterial, ['Azul', 'Blue', '#0000FF', 'PETG'])).rows[0].id;
  await db.query(withMaterial, [' azul', 'Blue', '#0000FF', 'MATTE']);
  await refused(withMaterial, ['AZUL ', 'Blue', '#0000FF', 'PETG'], /filaments_name_pt_material_key/);
  for (const material of ['ABS', 'pla', '', null]) await refused(withMaterial, ['Rosa', 'Pink', '#FF00FF', material], /filaments_material_check|null value/);
  await refused(`update public.filaments set material = 'ABS' where id = $1`, [petg], /filaments_material_check/);
  // Moving a filament into a material that already has its name is refused too.
  await refused(`update public.filaments set material = 'MATTE' where id = $1`, [blue], /filaments_name_pt_material_key/);
  await as('anon');
  await refused(withMaterial, ['Rosa', 'Pink', '#FF00FF', 'PLA'], /permission denied/);
  assert.deepEqual((await db.query('select material, count(*)::int as n from public.filaments group by material order by material')).rows,
    [{ material: 'MATTE', n: 1 }, { material: 'PETG', n: 1 }, { material: 'PLA', n: 1 }]);
  await as('authenticated', { uid: buyer });
  assert.equal((await db.query(`update public.filaments set material = 'PETG' returning id`)).rows.length, 0);
  console.log('20261231_filament_material: all checks passed');
} finally {
  await db.close();
}
