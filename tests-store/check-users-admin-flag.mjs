import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// A customer tries to become an administrator, in a full PostgreSQL in memory (PGlite) with the
// production rules for public.users (policies and is_admin() as they are live) plus
// 20261218_users_admin_flag_locked. Never touches the real backend.
// Usage: node tests-store/check-users-admin-flag.mjs <npm prefix with pglite>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const ADMIN = '30000000-0000-4000-8000-00000000000a';
const CUSTOMER = '30000000-0000-4000-8000-00000000000c';
async function as(role, uid = '') {
  await db.exec('reset role');
  await db.query("select set_config('test.uid', $1, false), set_config('test.jwt', $2, false)", [uid, uid ? JSON.stringify({ sub: uid, role, aal: 'aal1' }) : '']);
  await db.exec('set role ' + role);
}
const rows = async (sql) => (await db.query(sql)).rows;
async function fails(sql, code, message) {
  await assert.rejects(db.query(sql), (error) => { assert.equal(error.code, code, message + ' (' + error.message + ')'); return true; }, message);
}

try {
  await db.exec(`
    create role anon; create role authenticated;
    grant usage on schema public to anon, authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('test.jwt', true), '')::jsonb $$;
    grant execute on all functions in schema auth to anon, authenticated;
    create table public.users (id uuid primary key, email text, full_name text, is_admin boolean not null default false,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    insert into public.users (id, email, is_admin) values ('${ADMIN}', 'admin@example.test', true), ('${CUSTOMER}', 'ana@example.test', false);
    -- Too broad on purpose: the migration must take these away.
    grant all on public.users to anon, authenticated;
    create table public.site_settings (id boolean primary key default true check (id), admin_mfa_required boolean not null default false);
    insert into public.site_settings (id) values (true);
    alter table public.users enable row level security;
    create policy users_select_own on public.users for select to authenticated using ((select auth.uid()) = id);
    create policy users_update_own on public.users for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
    create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
      select exists (select 1 from public.users u where u.id = (select auth.uid()) and u.is_admin is true)
        and (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
          or not coalesce((select s.admin_mfa_required from public.site_settings s where s.id), true));
    $$;
    grant execute on function public.is_admin() to anon, authenticated;
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261218_users_admin_flag_locked.sql', import.meta.url), 'utf8'));

  await as('authenticated', CUSTOMER);
  assert.equal((await rows('select public.is_admin() v'))[0].v, false, 'a customer is not an administrator');
  // Every way of writing the flag is refused.
  await fails('update public.users set is_admin = true', '42501', 'the flag cannot be updated');
  await fails(`update public.users set is_admin = true where id = '${CUSTOMER}'`, '42501', 'not even on their own row');
  await fails(`update public.users set full_name = 'x', is_admin = true where id = '${CUSTOMER}'`, '42501', 'not alongside the name');
  await fails(`insert into public.users (id, is_admin) values ('30000000-0000-4000-8000-0000000000ff', true)`, '42501', 'no new profile rows');
  await fails(`delete from public.users where id = '${CUSTOMER}'`, '42501', 'no deleting profiles');
  await fails(`update public.users set email = 'admin@example.test' where id = '${CUSTOMER}'`, '42501', 'the e-mail is not theirs to change here');
  assert.equal((await rows('select public.is_admin() v'))[0].v, false, 'still not an administrator');
  // What they may do: read their own row and change their name. Others' rows stay out of reach.
  assert.deepEqual((await rows('select id from public.users')).map((row) => row.id), [CUSTOMER], 'reads only their own row');
  await db.exec(`update public.users set full_name = 'Ana' where id = '${CUSTOMER}'`);
  await db.exec(`update public.users set full_name = 'Hacked' where id = '${ADMIN}'`);
  await as('anon');
  await fails('select * from public.users', '42501', 'visitors read no profiles');
  await fails(`update public.users set is_admin = true`, '42501', 'visitors write nothing');
  await db.exec('reset role');
  assert.deepEqual(await rows('select id, full_name, is_admin from public.users order by id'), [
    { id: ADMIN, full_name: null, is_admin: true },
    { id: CUSTOMER, full_name: 'Ana', is_admin: false },
  ], 'only the customer\'s own name changed');
  console.log('users admin flag: a customer cannot become an administrator; all checks passed');
} finally {
  await db.close();
}
