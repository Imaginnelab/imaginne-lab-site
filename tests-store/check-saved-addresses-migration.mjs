import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// 20261215_saved_addresses in a full PostgreSQL in memory (PGlite). Never touches the real backend.
// Usage: node tests-store/check-saved-addresses-migration.mjs <npm prefix with pglite>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const A = '30000000-0000-4000-8000-0000000000a1';
const B = '30000000-0000-4000-8000-0000000000b2';

async function as(role, uid = '') {
  await db.exec('reset role');
  await db.query("select set_config('test.uid', $1, false)", [uid]);
  await db.exec('set role ' + role);
}
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
async function fails(sql, code, message, params = []) {
  await assert.rejects(db.query(sql, params), (error) => { assert.equal(error.code, code, message + ' (' + error.message + ')'); return true; }, message);
}
const insert = "insert into public.saved_addresses (name, line1, line2, city, province, postal_code) values ($1, $2, $3, $4, $5, $6) returning id";
const valid = ['Ana Souza', '123 Main Street', '', 'Vancouver', 'BC', 'V6B1A1'];

try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key);
    insert into auth.users values ('${A}'), ('${B}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant execute on all functions in schema auth to anon, authenticated;
    grant usage on schema public to anon, authenticated;
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261215_saved_addresses.sql', import.meta.url), 'utf8'));

  // Visitors can neither read nor write.
  await as('anon');
  await fails('select id from public.saved_addresses', '42501', 'anon cannot read');
  await fails(insert, '42501', 'anon cannot add', valid);

  // The owner adds and reads; user_id comes from the session and cannot be chosen.
  await as('authenticated', A);
  const [{ id }] = await rows(insert, valid);
  assert.equal((await rows('select id from public.saved_addresses')).length, 1, 'the owner reads their address');
  await fails('insert into public.saved_addresses (user_id, name, line1, city, province, postal_code) values ($1, $2, $3, $4, $5, $6)', '42501',
    'user_id cannot be written', [B, ...valid.filter((_, index) => index !== 2)]);
  await fails('select user_id from public.saved_addresses', '42501', 'user_id is not readable through the API');

  // Another account sees nothing and changes nothing.
  await as('authenticated', B);
  assert.equal((await rows('select id from public.saved_addresses')).length, 0, 'B does not see A');
  assert.equal((await rows("update public.saved_addresses set city = 'Hacked' where id = $1 returning id", [id])).length, 0, 'B cannot change A');
  assert.equal((await rows('delete from public.saved_addresses where id = $1 returning id', [id])).length, 0, 'B cannot remove A');
  await as('authenticated', A);
  assert.equal((await rows('select city from public.saved_addresses'))[0].city, 'Vancouver', 'A is untouched');

  // The checkout rules hold in the database too.
  await fails(insert, '23514', 'postal code of another province', ['Ana', '123 Main', '', 'Toronto', 'BC', 'M5V3L9']);
  await fails(insert, '23514', 'street needs a number', ['Ana', 'Main Street', '', 'Vancouver', 'BC', 'V6B1A1']);
  await fails(insert, '23514', 'postal code format', ['Ana', '123 Main', '', 'Vancouver', 'BC', 'V6B 1A1']);
  await fails(insert, '23514', 'unknown province', ['Ana', '123 Main', '', 'Vancouver', 'XX', 'V6B1A1']);
  await fails(insert, '23514', 'names are trimmed', [' Ana', '123 Main', '', 'Vancouver', 'BC', 'V6B1A1']);
  await fails(insert, '23514', 'long text is refused', ['Ana', '123 ' + 'x'.repeat(150), '', 'Vancouver', 'BC', 'V6B1A1']);

  // Changing keeps the owner and creation date; updated_at is the server's.
  const before = (await rows('select created_at, updated_at from public.saved_addresses where id = $1', [id]))[0];
  await rows("update public.saved_addresses set line2 = 'Apt 4' where id = $1", [id]);
  const after = (await rows('select line2, created_at, updated_at from public.saved_addresses where id = $1', [id]))[0];
  assert.equal(after.line2, 'Apt 4');
  assert.deepEqual(after.created_at, before.created_at, 'created_at stays');
  await fails('update public.saved_addresses set user_id = $1', '42501', 'the owner cannot move an address to another account', [B]);

  // At most ten per account; the other account has its own ten.
  for (let index = 1; index < 10; index++) await rows(insert, valid);
  await fails(insert, '54000', 'the eleventh address is refused', valid);
  await as('authenticated', B);
  await rows(insert, valid);
  assert.equal((await rows('select id from public.saved_addresses')).length, 1, 'B has its own list');

  // Removing an account removes its addresses.
  await db.exec('reset role');
  await db.query('delete from auth.users where id = $1', [A]);
  assert.equal((await rows('select count(*)::int n from public.saved_addresses'))[0].n, 1, 'addresses go with their account');
  console.log('saved_addresses migration: all checks passed');
} finally { await db.close(); }
