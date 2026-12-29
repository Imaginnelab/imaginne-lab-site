import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// 20261229_product_options in a full PostgreSQL in memory (PGlite). Never connects to the real
// Supabase backend. Usage: node tests-store/check-product-options-migration.mjs <npm prefix with @electric-sql/pglite>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const readMigration = (name) => readFile(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');
const baseFields = ['name_pt', 'name_en', 'name_es', 'description_pt', 'description_en', 'description_es', 'price_cad_cents',
  'image_path', 'extra_image_paths', 'model_path', 'model_bytes', 'is_active', 'sort_order'];
const buyer = '30000000-0000-4000-8000-000000000001';
const other = '30000000-0000-4000-8000-000000000002';
const product = {
  name_pt: 'Quadro', name_en: 'Frame', name_fr: '', description_pt: 'Descrição', description_en: 'Description', description_fr: '',
  price_cad_cents: 4990, image_path: 'frame.jpg', extra_image_paths: ['frame-blue.jpg'], model_path: null, model_bytes: null,
  is_active: true, sort_order: 0, category_pt: '', category_en: '', category_fr: '', material_pt: '', material_en: '', material_fr: '',
  finish_pt: '', finish_en: '', finish_fr: '', care_pt: '', care_en: '', care_fr: '',
  width_cm: null, height_cm: null, depth_cm: null, weight_g: null, stock_quantity: null,
};
const colors = [
  { name: 'Preto', hex: '#000000', locale: 'pt' },
  { name: 'Azul/branco', hex: '#0000ff', extra_hexes: ['#ffffff'], locale: 'pt' },
  { name: 'Blue/white', hex: '#0000FF', extra_hexes: ['#FFFFFF'], locale: 'en' },
];
const save = async (id, input = product, selected = colors) => (await db.query(
  'select public.save_product_with_colors($1, $2::jsonb, $3::jsonb) as id', [id, JSON.stringify(input), JSON.stringify(selected)])).rows[0].id;
const as = async (role, { uid = '', admin = false } = {}) => db.exec(`reset role; set test.uid='${uid}'; set test.is_admin='${admin}'; set role ${role}`);

try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    insert into auth.users values ('${buyer}'), ('${other}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.is_admin() returns boolean language sql stable as $$
      select coalesce(current_setting('test.is_admin', true), 'false') = 'true'
    $$;
    grant execute on function public.is_admin() to anon, authenticated;
    create table public.site_settings (id boolean primary key, maintenance_mode boolean not null);
    insert into public.site_settings values (true, false);
    grant select on public.site_settings to anon, authenticated;
    -- The server token gate (20261212_contact_messages / 20261212_login_limits).
    create table public.contact_gate (id boolean primary key, token_sha256 text not null);
    create function public.login_gate_ok(p_token text) returns boolean language sql stable security definer set search_path = '' as $$
      select not exists (select 1 from public.contact_gate g
        where g.token_sha256 <> encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex'));
    $$;
    revoke all on function public.login_gate_ok(text) from public, anon, authenticated;
    insert into public.contact_gate values (true, encode(sha256(convert_to('server-token', 'UTF8')), 'hex'));
    -- Supabase storage, as far as these policies need it.
    create schema storage;
    grant usage on schema storage to anon, authenticated;
    create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
      name text not null, owner uuid default nullif(current_setting('test.uid', true), '')::uuid, created_at timestamptz default now(), unique (bucket_id, name));
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
  `);
  // The products and colours as production has them before this migration.
  const initial = await readMigration('20261007_products');
  await db.exec(initial.match(/create table if not exists public.products \([\s\S]*?\n\);/)[0]);
  await db.exec(`
    alter table public.products add column extra_image_paths text[] not null default '{}',
      add column model_path text, add column model_bytes integer, add column view_count bigint not null default 0;
    alter table public.products enable row level security;
    create policy visible_products on public.products for select to anon, authenticated
      using ((is_active and not (select maintenance_mode from public.site_settings where id)) or (select public.is_admin()));
    create policy admin_inserts on public.products for insert to authenticated with check ((select public.is_admin()));
    create policy admin_updates on public.products for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
    grant select (id, ${baseFields.join(', ')}, view_count) on public.products to anon, authenticated;
    grant insert (${baseFields.join(', ')}), update (${baseFields.join(', ')}) on public.products to authenticated;
  `);
  for (const name of ['20261030_product_specifications', '20261030_product_specifications_write_permissions', '20261030_product_colors_relation',
    '20261030_product_colors_locale', '20261212_product_french']) await db.exec(await readMigration(name));
  await as('authenticated', { admin: true });
  const { name_fr: _a, description_fr: _b, category_fr: _c, material_fr: _d, finish_fr: _e, care_fr: _f, ...older } = product;
  void _a; void _b; void _c; void _d; void _e; void _f;
  const existing = await save(null, { ...product }, [{ name: 'Preto', hex: '#000000', locale: 'pt' }]);
  await db.exec('reset role');
  const before = (await db.query('select id, name_pt, image_path, extra_image_paths from public.products')).rows;

  const migration = await readMigration('20261229_product_options');
  await db.exec(migration);
  // Running it twice changes nothing (if not exists / or replace / on conflict).
  await db.exec(migration);
  assert.deepEqual((await db.query('select id, name_pt, image_path, extra_image_paths from public.products')).rows, before, 'existing products are untouched');
  assert.deepEqual((await db.query('select customer_photo, custom_colors, photo_colors from public.products')).rows,
    [{ customer_photo: false, custom_colors: false, photo_colors: {} }], 'existing products get the defaults');
  assert.deepEqual((await db.query('select extra_hexes from public.cor')).rows, [{ extra_hexes: [] }]);

  // --- Saving with the new options --------------------------------------------------------------
  await as('authenticated', { admin: true });
  const links = { 'frame-blue.jpg': ['#0000FF+#FFFFFF'] };
  const id = await save(null, { ...product, customer_photo: true, custom_colors: true, photo_colors: links });
  const row = (await db.query('select customer_photo, custom_colors, photo_colors from public.products where id=$1', [id])).rows[0];
  assert.deepEqual(row, { customer_photo: true, custom_colors: true, photo_colors: links });
  assert.deepEqual((await db.query('select name, hex, extra_hexes, locale from public.cor where product_id=$1 order by locale, sort_order', [id])).rows, [
    { name: 'Blue/white', hex: '#0000FF', extra_hexes: ['#FFFFFF'], locale: 'en' },
    { name: 'Preto', hex: '#000000', extra_hexes: [], locale: 'pt' },
    { name: 'Azul/branco', hex: '#0000FF', extra_hexes: ['#FFFFFF'], locale: 'pt' },
  ], 'tones are stored upper case, after the first');
  // An older build of the site does not send the new keys: the stored options stay.
  await save(id, older, colors);
  assert.deepEqual((await db.query('select customer_photo, custom_colors, photo_colors from public.products where id=$1', [id])).rows[0], row);
  // ... and removing a photo drops its links instead of failing the save.
  await save(id, { ...older, extra_image_paths: [] }, colors);
  assert.deepEqual((await db.query('select photo_colors from public.products where id=$1', [id])).rows[0].photo_colors, {});
  await save(id, { ...product, customer_photo: false, photo_colors: links });

  // Refused: links to a photo the product does not have, bad tone sets, too many tones, wrong types.
  for (const bad of [{ 'other.jpg': ['#000000'] }, { 'frame.jpg': ['#00000'] }, { 'frame.jpg': ['#0000ff'] }, { 'frame.jpg': [] },
    { 'frame.jpg': ['#000000+#111111+#222222+#333333+#444444'] }, { 'frame.jpg': [7] }]) {
    await assert.rejects(save(id, { ...product, photo_colors: bad }), { code: '23514' }, JSON.stringify(bad));
  }
  await assert.rejects(save(id, { ...product, customer_photo: 'yes' }), { code: '22023' });
  await assert.rejects(save(id, { ...product, photo_colors: [] }), { code: '22023' });
  await assert.rejects(save(id, product, [{ name: 'Mix', hex: '#000000', extra_hexes: ['#1', '#2'], locale: 'pt' }]), { code: '23514' });
  await assert.rejects(save(id, product, [{ name: 'Mix', hex: '#000000', extra_hexes: ['#111111', '#222222', '#333333', '#444444'], locale: 'pt' }]), { code: '23514' });
  await assert.rejects(save(id, product, [{ name: 'Mix', hex: null, extra_hexes: ['#111111'], locale: 'pt' }]), { code: '23514' }, 'extra tones need a first one');
  await assert.rejects(save(id, product, [{ name: 'Mix', hex: '#000000', extra_hexes: [1], locale: 'pt' }]), { code: '22023' });
  await assert.rejects(save(id, product, [{ name: 'Mix', hex: '#000000', tones: [], locale: 'pt' }]), { code: '22023' });
  await assert.rejects(save(id, { ...product, view_count: 9 }), { code: '22023' });

  // Visitors read the options, cannot write them; signed-in non-admins cannot either.
  await as('anon');
  assert.equal((await db.query('select custom_colors, photo_colors from public.products where id=$1', [id])).rows.length, 1);
  assert.equal((await db.query('select extra_hexes from public.cor where product_id=$1', [id])).rows.length, 3);
  await assert.rejects(db.query('update public.products set customer_photo=true'), { code: '42501' });
  await as('authenticated', { uid: buyer });
  await assert.rejects(save(id), { code: '42501' });
  assert.equal((await db.query('update public.products set custom_colors=true returning id')).rows.length, 0, 'RLS: no row to update');
  assert.equal((await db.query("update public.cor set extra_hexes='{#FFFFFF}' returning id")).rows.length, 0, 'RLS: no colour to update');

  // --- Buyer photos --------------------------------------------------------------------------
  await db.exec('reset role');
  assert.deepEqual((await db.query("select public, file_size_limit, allowed_mime_types from storage.buckets where id='order-photos'")).rows[0],
    { public: false, file_size_limit: 8388608, allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'] });
  const ticket = async (token = 'server-token') => (await db.query('select public.create_order_photo_ticket($1) as id', [token])).rows[0].id;
  const finish = async (id, token = 'server-token') => (await db.query('select public.finish_order_photo_ticket($1, $2) as ok', [id, token])).rows[0].ok;
  const upload = (name) => db.query("insert into storage.objects (bucket_id, name) values ('order-photos', $1)", [name]);
  const owned = async (paths) => (await db.query('select public.order_photos_owned($1) as n', [paths])).rows[0].n;

  await as('anon');
  await assert.rejects(ticket(), { code: '42501' }, 'visitors cannot get a ticket');
  await assert.rejects(upload(buyer + '/' + buyer + '.jpg'), { code: '42501' });
  await as('authenticated', { uid: buyer });
  await assert.rejects(ticket('wrong'), { code: '42501' }, 'without the server token there is no ticket');
  await assert.rejects(ticket(null), { code: '42501' });
  await assert.rejects(db.query('select * from public.order_photo_tickets'), { code: '42501' });
  await assert.rejects(db.query('insert into public.order_photo_tickets (user_id) values ($1)', [buyer]), { code: '42501' });
  const first = await ticket();
  // Only the buyer's own folder, only the ticket's name, only image extensions.
  await assert.rejects(upload(other + '/' + first + '.jpg'), { code: '42501' }, "another buyer's folder");
  await assert.rejects(upload(buyer + '/' + first + '.svg'), { code: '42501' });
  await assert.rejects(upload(buyer + '/' + first + '.jpg/../x.jpg'), { code: '42501' });
  await assert.rejects(upload(buyer + '/' + other + '.jpg'), { code: '42501' }, 'a made-up ticket');
  await upload(buyer + '/' + first + '.jpg');
  assert.equal(await finish(first), true);
  await assert.rejects(upload(buyer + '/' + first + '.png'), { code: '42501' }, 'a spent ticket takes no second file');
  assert.equal(await finish(first), false, 'a ticket is spent once');
  await assert.rejects(finish(first, 'wrong'), { code: '42501' });
  assert.equal(await owned([buyer + '/' + first + '.jpg']), 1);
  assert.equal(await owned([buyer + '/' + first + '.jpg', buyer + '/' + other + '.jpg']), 1, 'a missing file is not counted');
  assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='order-photos'")).rows[0].n, 1, 'the buyer reads their own file');
  assert.equal((await db.query("delete from storage.objects where bucket_id='order-photos' returning id")).rows.length, 0, 'buyers cannot delete');
  await db.exec('reset role');
  assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='order-photos'")).rows[0].n, 1, 'buyers cannot delete');

  // Another buyer: cannot see, count or reuse the first buyer's files or tickets.
  await as('authenticated', { uid: other });
  assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='order-photos'")).rows[0].n, 0);
  assert.equal(await owned([buyer + '/' + first + '.jpg']), 0);
  assert.equal(await finish(first), false);
  const second = await ticket();
  await assert.rejects(upload(buyer + '/' + second + '.jpg'), { code: '42501' });
  // An old ticket expires.
  await db.exec('reset role');
  await db.query("update public.order_photo_tickets set created_at = now() - interval '16 minutes' where id=$1", [second]);
  await as('authenticated', { uid: other });
  await assert.rejects(upload(other + '/' + second + '.jpg'), { code: '42501' }, 'tickets last 15 minutes');

  // 40 tickets an hour per buyer.
  await as('authenticated', { uid: buyer });
  for (let i = 1; i < 40; i += 1) await ticket();
  await assert.rejects(ticket(), { code: '54000' });

  // Administrators read and delete every file.
  await as('authenticated', { uid: other, admin: true });
  assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='order-photos'")).rows[0].n, 1);
  assert.equal((await db.query("delete from storage.objects where bucket_id='order-photos' returning id")).rows.length, 1);
  await db.exec('reset role');
  for (const fn of ['create_order_photo_ticket(text)', 'order_photo_upload_allowed(text)', 'finish_order_photo_ticket(uuid,text)', 'order_photos_owned(text[])']) {
    const info = (await db.query(`select prosecdef, proconfig, has_function_privilege('anon', oid, 'execute') as anon from pg_proc where oid='public.${fn}'::regprocedure`)).rows[0];
    assert.deepEqual(info, { prosecdef: true, proconfig: ['search_path=""'], anon: false }, fn);
  }
  console.log('20261229_product_options: all checks passed');
} finally {
  await db.close();
}
