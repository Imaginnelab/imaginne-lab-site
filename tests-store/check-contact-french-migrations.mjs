import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// Full PostgreSQL checks in memory. Never connects to the real Supabase backend.
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const readMigration = (name) => readFile(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');
const baseFields = ['name_pt', 'name_en', 'name_es', 'description_pt', 'description_en', 'description_es', 'price_cad_cents',
  'image_path', 'extra_image_paths', 'model_path', 'model_bytes', 'is_active', 'sort_order'];
const textFields = ['category', 'material', 'finish', 'care'].flatMap((field) => ['pt', 'en', 'es'].map((lang) => field + '_' + lang));
const numericFields = ['width_cm', 'height_cm', 'depth_cm', 'weight_g', 'stock_quantity'];
const writable = [...baseFields, ...textFields, ...numericFields];
const product = {
  ...Object.fromEntries(textFields.map((key) => [key, ''])), ...Object.fromEntries(numericFields.map((key) => [key, null])),
  name_pt: 'Vaso', name_en: 'Vase', name_es: 'Florero', description_pt: 'Descrição', description_en: 'Description', description_es: 'Descripción',
  price_cad_cents: 4990, image_path: 'vase.jpg', extra_image_paths: [], model_path: null, model_bytes: null, is_active: true, sort_order: 0,
};
const activeId = '10000000-0000-4000-8000-000000000001';
const inactiveId = '10000000-0000-4000-8000-000000000002';
const colors = [{ name: 'Verde', hex: '#556B2F' }, { name: 'Branco', hex: '#FFFFFF' }];
const save = async (id, input = product, selectedColors = colors) => (await db.query(
  'select public.save_product_with_colors($1, $2::jsonb, $3::jsonb) as id', [id, JSON.stringify(input), JSON.stringify(selectedColors)],
)).rows[0].id;
const rows = async (id) => (await db.query('select name, hex, sort_order from public.cor where product_id=$1 order by sort_order', [id])).rows;
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.is_admin() returns boolean language sql stable as $$
      select coalesce(current_setting('test.is_admin', true), 'false') = 'true'
    $$;
    create table public.site_settings (id boolean primary key, maintenance_mode boolean not null);
    insert into public.site_settings values (true, false);
    grant select on public.site_settings to anon, authenticated;
  `);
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
    create policy admin_deletes on public.products for delete to authenticated using ((select public.is_admin()));
    grant select (id, ${baseFields.join(', ')}, view_count) on public.products to anon, authenticated;
    grant insert (${baseFields.join(', ')}), update (${baseFields.join(', ')}) on public.products to authenticated;
    grant delete on public.products to authenticated;
  `);
  await db.exec(await readMigration('20261030_product_specifications'));
  await db.exec(await readMigration('20261030_product_specifications_write_permissions'));
  const seed = async (id, active) => db.query(`insert into public.products (id, ${writable.join(', ')})
    select $1::uuid, ${writable.map((key) => 'r.' + key).join(', ')} from jsonb_populate_record(null::public.products, $2::jsonb) r`,
  [id, JSON.stringify({ ...product, is_active: active })]);
  await seed(activeId, true); await seed(inactiveId, false);
  await db.query('update public.products set colors_pt=$1, colors_en=$2 where id=$3',
    ['Verde (#556B2F), Branco (#FFFFFF)', 'Green (#556B2F), Azul (#0000FF)', activeId]);
  await db.query('update public.products set colors_pt=$1 where id=$2', ['Preto (#000000)', inactiveId]);
  const before = (await db.query('select id, name_pt, stock_quantity, width_cm from public.products order by id')).rows;
  await db.exec(await readMigration('20261030_product_colors_relation'));
  assert.deepEqual((await db.query('select id, name_pt, stock_quantity, width_cm from public.products order by id')).rows, before);
  assert.equal((await db.query("select count(*)::int n from information_schema.columns where table_schema='public' and table_name='products' and column_name ~ '^(colors|sizes|personalization)_(pt|en|es)$'")).rows[0].n, 0);
  assert.deepEqual(await rows(activeId), [...colors, { name: 'Azul', hex: '#0000FF' }].map((c, sort_order) => ({ ...c, sort_order })));
  assert.equal((await db.query('select count(distinct id)::int n from public.cor')).rows[0].n, 4);
  assert.equal((await db.query("select prosecdef from pg_proc where oid='public.save_product_with_colors(uuid,jsonb,jsonb)'::regprocedure")).rows[0].prosecdef, false);

  // Visitors only see colours of publicly visible products, including maintenance.
  await db.exec('set role anon');
  assert.equal((await db.query('select * from public.cor')).rows.length, 3);
  await assert.rejects(save(activeId), { code: '42501' });
  await assert.rejects(db.query('insert into public.cor (product_id,name,sort_order) values ($1,$2,3)', [activeId, 'Forbidden']), { code: '42501' });
  await db.exec('reset role; update public.site_settings set maintenance_mode=true; set role anon');
  assert.equal((await db.query('select * from public.cor')).rows.length, 0);
  await db.exec('reset role; update public.site_settings set maintenance_mode=false; set role authenticated');
  await assert.rejects(save(activeId), { code: '42501' });
  await assert.rejects(db.query('insert into public.cor (product_id,name,sort_order) values ($1,$2,3)', [activeId, 'Forbidden']), { code: '42501' });
  assert.equal((await db.query('delete from public.cor returning id')).rows.length, 0);
  assert.equal((await db.query("update public.cor set name='Forbidden' returning id")).rows.length, 0);

  // An authenticated administrator can create/update a product with many child colours.
  await db.exec("reset role; set test.is_admin='true'; set role authenticated");
  const newId = await save(null, { ...product, is_active: false });
  assert.notEqual(newId, activeId);
  assert.deepEqual(await rows(newId), colors.map((c, sort_order) => ({ ...c, sort_order })));
  await save(newId, { ...product, name_pt: 'Atualizado' }, [{ name: 'Azul', hex: '#0000ff' }]);
  assert.deepEqual(await rows(newId), [{ name: 'Azul', hex: '#0000FF', sort_order: 0 }]);
  assert.equal((await rows(activeId)).length, 3);

  // A colour failure rolls back the product UPDATE and the child DELETE/INSERT.
  await assert.rejects(save(newId, { ...product, name_pt: 'Must roll back' }, [{ name: 'Invalid', hex: 'url(evil)' }]), { code: '23514' });
  assert.equal((await db.query('select name_pt from public.products where id=$1', [newId])).rows[0].name_pt, 'Atualizado');
  assert.deepEqual(await rows(newId), [{ name: 'Azul', hex: '#0000FF', sort_order: 0 }]);
  const countBefore = (await db.query('select count(*)::int n from public.products')).rows[0].n;
  await assert.rejects(save(null, product, [{ name: 'Invalid', hex: '#FFF' }]), { code: '23514' });
  assert.equal((await db.query('select count(*)::int n from public.products')).rows[0].n, countBefore);
  await assert.rejects(save(newId, product, [{ name: 'Azul', hex: null }, { name: 'azul', hex: null }]), { code: '23505' });
  await assert.rejects(save(newId, { ...product, created_by: inactiveId }), { code: '22023' });
  await assert.rejects(save(newId, { ...product, sizes_pt: 'obsolete' }), { code: '22023' });
  await assert.rejects(save(newId, product, Array.from({ length: 21 }, (_, i) => ({ name: String(i), hex: null }))), { code: '22023' });
  await assert.rejects(save('10000000-0000-4000-8000-999999999999'), { code: 'P0002' });
  await assert.rejects(db.query('select created_by from public.products'), { code: '42501' });
  await assert.rejects(db.query('update public.products set view_count=99 where id=$1', [newId]), { code: '42501' });
  await assert.rejects(db.query('update public.cor set product_id=$1 where product_id=$2', [activeId, newId]), { code: '42501' });

  await save(newId, product, []);
  assert.equal((await rows(newId)).length, 0);
  await save(newId);
  await db.query('delete from public.products where id=$1', [newId]);
  assert.equal((await rows(newId)).length, 0);
  assert.equal((await rows(activeId)).length, 3);
  await db.exec('reset role');
  assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.cor'::regclass")).rows[0].relrowsecurity, true);
  const previousColors = (await db.query('select id, product_id, name, hex, sort_order from public.cor order by id')).rows;
  await db.exec(await readMigration('20261030_product_colors_locale'));
  assert.deepEqual((await db.query('select id, product_id, name, hex, sort_order from public.cor order by id')).rows, previousColors);
  assert.ok((await db.query('select locale from public.cor')).rows.every((row) => row.locale === 'pt'));
  await db.exec('set role authenticated');
  const translated = [{ name: 'Verde', hex: '#556B2F', locale: 'pt' }, { name: 'Green', hex: '#556B2F', locale: 'en' }, { name: 'Verde', hex: '#556B2F', locale: 'es' }];
  const translatedId = await save(null, { ...product, is_active: false }, translated);
  const translatedRows = async () => (await db.query('select name, hex, locale, sort_order from public.cor where product_id=$1 order by locale, sort_order', [translatedId])).rows;
  assert.deepEqual(await translatedRows(), [translated[1], translated[2], translated[0]].map((color) => ({ ...color, sort_order: 0 })));
  const twentyEach = ['pt', 'en', 'es'].flatMap((locale) => Array.from({ length: 20 }, (_, i) => ({ name: 'Colour ' + i, hex: null, locale })));
  await save(translatedId, product, twentyEach);
  assert.equal((await translatedRows()).length, 60);
  await assert.rejects(save(translatedId, product, Array.from({ length: 21 }, (_, i) => ({ name: String(i), hex: null, locale: 'pt' }))), { code: '23514' });
  assert.equal((await translatedRows()).length, 60);
  for (const invalidColor of [{ name: 'Bad', hex: null }, { name: 'Bad', hex: null, locale: 'fr' }]) {
    await assert.rejects(save(translatedId, product, [invalidColor]), { code: '22023' });
  }
  await assert.rejects(save(translatedId, product, [{ name: 'Same', hex: null, locale: 'en' }, { name: 'same', hex: null, locale: 'en' }]), { code: '23505' });
  await save(translatedId, { ...product, is_active: false }, translated);
  assert.equal((await translatedRows()).length, 3);
  await db.exec("reset role; set test.is_admin='false'; set role authenticated");
  await assert.rejects(save(translatedId, product, translated), { code: '42501' });
  assert.equal((await db.query('select * from public.cor where product_id=$1', [translatedId])).rows.length, 0);
  await db.exec('reset role; set role anon');
  assert.equal((await db.query('select * from public.cor where product_id=$1', [translatedId])).rows.length, 0);
  await assert.rejects(save(translatedId, product, translated), { code: '42501' });
  await db.exec('reset role');

  // 20261212_product_french: French columns and colours, Spanish kept but retired.
  const beforeFrench = (await db.query('select id, name_pt, name_en, name_es from public.products order by id')).rows;
  await db.exec(await readMigration('20261212_product_french'));
  assert.deepEqual((await db.query('select id, name_pt, name_en, name_es from public.products order by id')).rows, beforeFrench);
  assert.ok((await db.query('select name_fr, description_fr from public.products')).rows.every((row) => row.name_fr === '' && row.description_fr === ''));
  const french = { ...product, name_fr: 'Vase FR', description_fr: 'Description FR', category_fr: 'Déco' };
  delete french.name_es; delete french.description_es;
  for (const key of Object.keys(french)) if (key.endsWith('_es')) delete french[key];
  const frColors = [{ name: 'Verde', hex: '#556B2F', locale: 'pt' }, { name: 'Green', hex: '#556B2F', locale: 'en' }, { name: 'Vert', hex: '#556B2F', locale: 'fr' }];
  await db.exec("set test.is_admin='true'; set role authenticated");
  const frId = await save(null, { ...french, is_active: false }, frColors);
  let frRow = (await db.query('select name_fr, name_es, description_es, category_fr from public.products where id=$1', [frId])).rows[0];
  assert.deepEqual(frRow, { name_fr: 'Vase FR', name_es: 'Vase', description_es: 'Description', category_fr: 'Déco' });
  assert.equal((await db.query("select count(*)::int n from public.cor where product_id=$1 and locale='fr'", [frId])).rows[0].n, 1);
  await save(frId, { ...french, name_en: 'Renamed', name_fr: '' }, frColors);
  frRow = (await db.query('select name_fr, name_es from public.products where id=$1', [frId])).rows[0];
  assert.deepEqual(frRow, { name_fr: '', name_es: 'Vase' }, 'saving without Spanish keeps the stored Spanish text');
  await assert.rejects(save(frId, french, [{ name: 'Rojo', hex: null, locale: 'es' }]), { code: '22023' });
  await assert.rejects(save(frId, { ...french, name_fr: 'x'.repeat(121) }, frColors), { code: '23514' });
  await assert.rejects(save(frId, { ...french, unknown_fr: 'x' }, frColors), { code: '22023' });
  await db.exec("reset role; set test.is_admin='false'; set role authenticated");
  await assert.rejects(save(frId, french, frColors), { code: '42501' });
  await assert.rejects(db.query("update public.products set name_fr='hack' where id=$1 returning id", [frId]).then((r) => { if (r.rows.length === 0) throw Object.assign(new Error('blocked'), { code: '42501' }); }), { code: '42501' });
  await db.exec('reset role; set role anon');
  assert.equal((await db.query('select name_fr from public.products where id=$1', [activeId])).rows.length, 1, 'visitors read French names');
  await assert.rejects(db.query("update public.products set name_fr='hack'"), { code: '42501' });
  await db.exec('reset role');

  // 20261212_contact_messages: visitors can only submit; administrators read, mark and delete.
  await db.exec(await readMigration('20261212_contact_messages'));
  const hash = (n) => n.toString(16).padStart(64, '0');
  const submit = (overrides = {}) => {
    const args = { name: 'Ana', email: 'Ana@Example.com ', phone: '+1 514 555 0100', message: 'Hello', locale: 'en', hash: hash(1), token: null, ...overrides };
    return db.query('select public.submit_contact_message($1,$2,$3,$4,$5,$6,$7) as id',
      [args.name, args.email, args.phone, args.message, args.locale, args.hash, args.token]);
  };
  await db.exec('set role anon');
  const firstId = (await submit()).rows[0].id;
  assert.ok(firstId);
  await assert.rejects(db.query('select * from public.contact_messages'), { code: '42501' });
  await assert.rejects(db.query("insert into public.contact_messages (name,email,message,locale,sender_hash) values ('a','a@b.co','m','en',$1)", [hash(9)]), { code: '42501' });
  await assert.rejects(db.query('select * from public.contact_gate'), { code: '42501' });
  for (const bad of [{ name: ' ' }, { email: 'not-an-email' }, { message: '' }, { locale: 'es' }, { hash: 'abc' }, { phone: '1'.repeat(41) }, { message: 'x'.repeat(4001) }]) {
    await assert.rejects(submit(bad), { code: '23514' }, JSON.stringify(Object.keys(bad)));
  }
  for (let i = 0; i < 4; i += 1) await submit();
  await assert.rejects(submit(), { code: '54000' }, 'sixth message in an hour from one sender is refused');
  await submit({ hash: hash(2) });
  await db.exec('reset role; set role authenticated');
  assert.equal((await db.query('select id, message from public.contact_messages')).rows.length, 0, 'signed-in non-admins see nothing');
  assert.equal((await db.query('update public.contact_messages set handled=true returning id')).rows.length, 0);
  assert.equal((await db.query('delete from public.contact_messages returning id')).rows.length, 0);
  await assert.rejects(db.query("update public.contact_messages set message='changed'"), { code: '42501' });
  await db.exec("reset role; set test.is_admin='true'; set role authenticated");
  const stored = (await db.query('select email, handled from public.contact_messages where id=$1', [firstId])).rows[0];
  assert.deepEqual(stored, { email: 'ana@example.com', handled: false });
  await assert.rejects(db.query('select sender_hash from public.contact_messages'), { code: '42501' });
  assert.equal((await db.query('update public.contact_messages set handled=true where id=$1 returning id', [firstId])).rows.length, 1);
  await assert.rejects(db.query("update public.contact_messages set message='changed' where id=$1", [firstId]), { code: '42501' });
  assert.equal((await db.query('delete from public.contact_messages where id=$1 returning id', [firstId])).rows.length, 1);
  assert.equal((await db.query('select count(*)::int n from public.contact_messages')).rows[0].n, 5);

  // With the gate configured, a direct call without the server's token is refused.
  await db.exec('reset role');
  await db.query("insert into public.contact_gate (id, token_sha256) values (true, encode(sha256(convert_to('server-token', 'UTF8')), 'hex'))");
  await db.exec('set role anon');
  await assert.rejects(submit({ hash: hash(3) }), { code: '42501' });
  await assert.rejects(submit({ hash: hash(3), token: 'wrong' }), { code: '42501' });
  assert.ok((await submit({ hash: hash(3), token: 'server-token' })).rows[0].id);
  await db.exec('reset role');
  const definer = (await db.query("select prosecdef, proconfig from pg_proc where oid='public.submit_contact_message(text,text,text,text,text,text,text)'::regprocedure")).rows[0];
  assert.equal(definer.prosecdef, true);
  assert.deepEqual(definer.proconfig, ['search_path=""']);

  // 20261212_action_limits: per-account limits decided by the database, from the JWT.
  await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$`);
  await db.exec(await readMigration('20261212_action_limits'));
  const slot = async (action) => (await db.query('select public.take_action_slot($1) as ok', [action])).rows[0].ok;
  await db.exec("set role anon");
  await assert.rejects(slot('checkout'), { code: '42501' }, 'visitors cannot even call it');
  await db.exec("reset role; set test.uid=''; set role authenticated");
  assert.equal(await slot('checkout'), false, 'no account, no slot');
  await db.exec("reset role; set test.uid='30000000-0000-4000-8000-000000000001'; set role authenticated");
  for (let i = 0; i < 20; i += 1) assert.equal(await slot('checkout'), true);
  assert.equal(await slot('checkout'), false, 'the 21st checkout in ten minutes is refused');
  assert.equal(await slot('shipping_quote'), true, 'limits are per action');
  await assert.rejects(slot('anything'), { code: '22023' });
  await assert.rejects(db.query('select * from public.action_hits'), { code: '42501' });
  await assert.rejects(db.query("insert into public.action_hits (user_id, action) values ('30000000-0000-4000-8000-000000000001', 'checkout')"), { code: '42501' });
  await db.exec("reset role; set test.uid='30000000-0000-4000-8000-000000000002'; set role authenticated");
  assert.equal(await slot('checkout'), true, 'another account has its own budget');
  await db.exec('reset role');
  await db.query("update public.action_hits set at = now() - interval '11 minutes' where user_id = '30000000-0000-4000-8000-000000000001'");
  await db.exec("set test.uid='30000000-0000-4000-8000-000000000001'; set role authenticated");
  assert.equal(await slot('checkout'), true, 'the window slides');
  await db.exec('reset role');

  // 20261212_login_limits: failed sign-ins per (e-mail + address) pair and per address, server only.
  await db.exec('create or replace function public.rls_auto_enable() returns event_trigger language plpgsql security definer as $$ begin end $$');
  await db.exec('grant execute on function public.rls_auto_enable() to anon, authenticated');
  await db.exec(await readMigration('20261212_login_limits'));
  const h = (n) => n.toString(16).padStart(64, '0');
  const allowed = (pair, ip, token = 'server-token') => db.query('select public.login_allowed($1,$2,$3) as ok', [pair, ip, token]).then((r) => r.rows[0].ok);
  const fail = (pair, ip, token = 'server-token') => db.query('select public.note_login_failure($1,$2,$3)', [pair, ip, token]);
  await db.exec('set role anon');
  await assert.rejects(allowed(h(1), h(2), 'wrong'), { code: '42501' }, 'without the server token nothing is read');
  await assert.rejects(fail(h(1), h(2), null), { code: '42501' }, 'nor written');
  await assert.rejects(db.query('select * from public.login_failures'), { code: '42501' });
  await assert.rejects(db.query('select public.login_gate_ok($1)', ['server-token']), { code: '42501' });
  await assert.rejects(allowed('not-hex', h(2)), { code: '22023' });
  assert.equal(await allowed(h(1), h(2)), true);
  for (let i = 0; i < 5; i += 1) await fail(h(1), h(2));
  assert.equal(await allowed(h(1), h(2)), false, 'five failures lock this pair');
  assert.equal(await allowed(h(3), h(2)), true, 'another e-mail from the same address still may try');
  // The pair hash already contains the address: the same e-mail elsewhere is another pair.
  assert.equal(await allowed(h(6), h(4)), true, 'the same e-mail from another address is not locked out');
  for (let i = 0; i < 25; i += 1) await fail(h(100 + i), h(2));
  assert.equal(await allowed(h(5), h(2)), false, 'thirty failures lock the address');
  await db.query('select public.clear_login_failures($1,$2)', [h(1), 'server-token']);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int n from public.login_failures where pair_hash=$1', [h(1)])).rows[0].n, 0);
  await db.query("update public.login_failures set at = now() - interval '16 minutes'");
  await db.exec('set role anon');
  assert.equal(await allowed(h(5), h(2)), true, 'the window slides');
  await db.exec('reset role');
  assert.equal((await db.query("select has_function_privilege('anon', 'public.rls_auto_enable()', 'execute') as x")).rows[0].x, false);
  console.log('French and contact migrations passed: French columns/colours with Spanish preserved, admin-only writes, contact inbox RLS, field checks, per-sender limit, the server token gate and per-account provider limits and server-only login throttling.');
} catch (error) {
  console.error(error.stack, { code: error.code, message: error.message, detail: error.detail, position: error.position, where: error.where });
  process.exitCode = 1;
} finally { await db.close(); }
