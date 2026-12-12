import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// 20261214_admin_mfa_optional in a full PostgreSQL in memory (PGlite), on top of the store
// integrity migration. Never touches the real backend.
// Usage: node tests-store/check-admin-mfa-optional-migration.mjs <npm prefix with pglite>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const migration = (name) => readFile(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');
const ADMIN = '30000000-0000-4000-8000-00000000000a';
const CUSTOMER = '30000000-0000-4000-8000-00000000000c';

async function as(role, uid = '', aal = '') {
  await db.exec('reset role');
  await db.query("select set_config('test.uid', $1, false), set_config('test.jwt', $2, false)", [uid, uid ? JSON.stringify({ sub: uid, role, aal }) : '']);
  await db.exec('set role ' + role);
}
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const isAdmin = async () => (await one('select public.is_admin() v')).v;
async function fails(sql, code, message) {
  await assert.rejects(db.query(sql), (error) => { assert.equal(error.code, code, message + ' (' + error.message + ')'); return true; }, message);
}

try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('test.jwt', true), '')::jsonb $$;
    grant execute on all functions in schema auth to anon, authenticated;
    create table public.users (id uuid primary key, is_admin boolean not null default false);
    insert into public.users values ('${ADMIN}', true), ('${CUSTOMER}', false);
    create table public.products (id uuid primary key, stock_quantity integer);
    create table public.site_settings (id boolean primary key default true check (id), maintenance_mode boolean not null default false);
    insert into public.site_settings (id) values (true);
    grant select (id, maintenance_mode) on public.site_settings to anon, authenticated;
    alter table public.site_settings enable row level security;
    create policy "site settings: public reads" on public.site_settings for select to anon, authenticated using (true);
  `);
  await db.exec((await migration('20261212_contact_messages')).match(/create table if not exists public.contact_gate[\s\S]*?revoke all on public.contact_gate from public, anon, authenticated;/)[0]);
  await db.exec(await migration('20261212_login_limits'));
  await db.exec(await migration('20261212_action_limits'));
  await db.exec(await migration('20261213_store_integrity'));
  await as('authenticated', ADMIN, 'aal1');
  assert.equal(await isAdmin(), false, 'before this migration an administrator needed aal2');
  await db.exec('reset role');
  await db.exec(await migration('20261214_admin_mfa_optional'));

  // Off by default: the profile flag alone makes an administrator, at any assurance level.
  await as('anon'); assert.equal(await isAdmin(), false, 'anon is never admin');
  assert.equal((await one('select admin_mfa_required v from public.site_settings')).v, false, 'visitors may read the setting, and it starts off');
  await as('authenticated', CUSTOMER, 'aal2'); assert.equal(await isAdmin(), false, 'a customer is never admin');
  await as('authenticated', ADMIN, 'aal1'); assert.equal(await isAdmin(), true, 'optional: admin at aal1 is admin');
  await as('authenticated', ADMIN, 'aal2'); assert.equal(await isAdmin(), true, 'optional: admin at aal2 is admin');

  // Nobody writes the setting directly; turning it on needs aal2; customers and anon cannot.
  await as('authenticated', ADMIN, 'aal2');
  await fails('update public.site_settings set admin_mfa_required = true', '42501', 'no direct update of the setting');
  await as('anon');
  await fails('select public.set_admin_mfa_required(true)', '42501', 'anon cannot switch it');
  await as('authenticated', CUSTOMER, 'aal2');
  await fails('select public.set_admin_mfa_required(true)', '42501', 'a customer cannot switch it');
  await as('authenticated', ADMIN, 'aal1');
  await fails('select public.set_admin_mfa_required(true)', '42501', 'turning it on needs a session at aal2');
  await fails('select public.set_admin_mfa_required(null)', '22023', 'null is refused');

  await as('authenticated', ADMIN, 'aal2');
  assert.equal((await one('select public.set_admin_mfa_required(true) v')).v, true, 'an admin at aal2 turns it on');
  // Required: aal1 is no longer enough, at every check that uses is_admin().
  await as('authenticated', ADMIN, 'aal1'); assert.equal(await isAdmin(), false, 'required: admin at aal1 is refused');
  await fails('select public.set_admin_mfa_required(false)', '42501', 'required: an aal1 session cannot turn it off either');
  await fails("select public.log_admin_action('maintenance')", '42501', 'required: aal1 admin cannot act');
  await as('authenticated', ADMIN, ''); assert.equal(await isAdmin(), false, 'required: missing aal claim is refused');
  await as('authenticated', ADMIN, 'aal2'); assert.equal(await isAdmin(), true, 'required: admin at aal2 is admin');
  assert.equal((await one('select public.set_admin_mfa_required(false) v')).v, false, 'an admin at aal2 turns it off');
  await as('authenticated', ADMIN, 'aal1'); assert.equal(await isAdmin(), true, 'off again: aal1 admin is admin');

  // Every switch is on the audit trail, in the caller's name.
  await db.exec('reset role');
  const audit = (await db.query("select actor, action, details from public.admin_audit where action = 'mfa_policy' order by id")).rows;
  assert.deepEqual(audit.map((row) => [row.actor, row.details.required]), [[ADMIN, true], [ADMIN, false]], 'both switches audited');

  // A missing settings row counts as required (fail closed).
  await db.exec('delete from public.site_settings');
  await as('authenticated', ADMIN, 'aal1'); assert.equal(await isAdmin(), false, 'no settings row: aal1 admin is refused');
  console.log('Optional admin MFA migration passed: off by default, aal2 needed to turn it on, enforced everywhere when on, audited, fail closed without settings.');
} finally { await db.close(); }
