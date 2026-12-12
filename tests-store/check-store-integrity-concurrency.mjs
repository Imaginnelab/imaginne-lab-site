import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Concurrency of 20261213_store_integrity on a real, local PostgreSQL server (embedded-postgres),
// with one connection per simultaneous request. Never touches the real backend.
// Usage: node tests-store/check-store-integrity-concurrency.mjs <npm prefix with embedded-postgres and pg>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing embedded-postgres and pg.');
const load = createRequire(resolve(process.argv[2], 'package.json'));
const { default: EmbeddedPostgres } = await import('file://' + load.resolve('embedded-postgres').replace(/\\/g, '/'));
const { Client } = load('pg');
const migration = (name) => readFile(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');

const TOKEN = 'server-token-for-tests';
const ADMIN = '30000000-0000-4000-8000-00000000000a';
const CUSTOMER = '30000000-0000-4000-8000-00000000000c';
const LAST = '10000000-0000-4000-8000-000000000001';
const FIVE = '10000000-0000-4000-8000-000000000002';
const ONCE = '10000000-0000-4000-8000-000000000003';
const dir = await mkdtemp(join(tmpdir(), 'imaginne-pg-'));
const port = 54329;
const server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'local-test-only', port, persistent: false, onLog: () => {} });
const connect = async () => { const client = new Client({ host: '127.0.0.1', port, user: 'postgres', password: 'local-test-only', database: 'postgres' }); await client.connect(); return client; };
// N clients at once, each as its own role and JWT, all released by the same barrier.
async function race(n, role, uid, aal, sql, params) {
  const clients = await Promise.all(Array.from({ length: n }, connect));
  try {
    for (const client of clients) {
      await client.query("select set_config('test.uid', $1, false), set_config('test.jwt', $2, false)", [uid, uid ? JSON.stringify({ sub: uid, aal }) : '']);
      await client.query('set role ' + role);
    }
    return await Promise.all(clients.map((client, i) => client.query(sql, params(i)).then((r) => r.rows[0].v, (error) => 'error:' + error.code)));
  } finally { await Promise.all(clients.map((client) => client.end())); }
}
const count = (values, value) => values.filter((v) => v === value).length;
const items = (product, quantity) => JSON.stringify([{ product_id: product, quantity }]);

await server.initialise();
await server.start();
const admin = await connect();
try {
  await admin.query(`
    create role anon; create role authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('test.jwt', true), '')::jsonb $$;
    grant execute on all functions in schema auth to anon, authenticated;
    create table public.users (id uuid primary key, is_admin boolean not null default false);
    insert into public.users values ('${ADMIN}', true), ('${CUSTOMER}', false);
    create table public.products (id uuid primary key, stock_quantity integer);
    insert into public.products values ('${LAST}', 1), ('${FIVE}', 5), ('${ONCE}', 10);
  `);
  await admin.query((await migration('20261212_contact_messages')).match(/create table if not exists public.contact_gate[\s\S]*?revoke all on public.contact_gate from public, anon, authenticated;/)[0]);
  await admin.query("insert into public.contact_gate (id, token_sha256) values (true, encode(sha256(convert_to($1, 'UTF8')), 'hex'))", [TOKEN]);
  await admin.query(await migration('20261212_login_limits'));
  await admin.query(await migration('20261212_action_limits'));
  await admin.query(await migration('20261213_store_integrity'));

  // 20 shoppers try to hold the last unit at the same instant: exactly one gets it.
  const holds = await race(20, 'anon', '', '', "select public.reserve_stock($1, $2::jsonb, now() + interval '30 minutes', $3) v",
    (i) => ['cs_test_hold' + i, items(LAST, 1), TOKEN]);
  assert.equal(count(holds, true), 1, 'one hold for the last unit: ' + holds.join(','));
  assert.equal(count(holds, false), 19, 'the others are refused');
  assert.equal((await admin.query('select coalesce(sum(quantity), 0)::int n from public.stock_reservations where product_id = $1', [LAST])).rows[0].n, 1);

  // 20 different paid sessions for a product with 5 in stock, at once: 5 fulfilled, stock 0, never negative.
  const sales = await race(20, 'anon', '', '', "select public.fulfill_checkout($1, $2, 1000, 'cad', $3::jsonb, $4) v",
    (i) => ['cs_test_sale' + i, CUSTOMER, items(FIVE, 1), TOKEN]);
  assert.equal(count(sales, 'fulfilled'), 5, 'five sales fit the stock: ' + sales.join(','));
  assert.equal(count(sales, 'oversold'), 15, 'the rest are flagged, not lost');
  assert.equal((await admin.query('select stock_quantity n from public.products where id = $1', [FIVE])).rows[0].n, 0);

  // The same paid session delivered 10 times at once (Stripe retries): one decrement.
  const repeats = await race(10, 'anon', '', '', "select public.fulfill_checkout('cs_test_same', $1, 1000, 'cad', $2::jsonb, $3) v",
    () => [CUSTOMER, items(ONCE, 3), TOKEN]);
  assert.equal(count(repeats, 'fulfilled'), 1, 'one fulfillment: ' + repeats.join(','));
  assert.equal(count(repeats, 'duplicate'), 9, 'the rest are duplicates');
  assert.equal((await admin.query('select stock_quantity n from public.products where id = $1', [ONCE])).rows[0].n, 7);

  // 10 admin tabs save the same order at once: one lease.
  const leases = await race(10, 'authenticated', ADMIN, 'aal2', "select public.take_order_lock('cs_test_order') v", () => []);
  assert.equal(leases.filter((v) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)).length, 1, 'one lease: ' + leases.join(','));
  assert.equal(count(leases, null), 9);

  console.log('Store integrity concurrency passed on PostgreSQL: one hold for the last unit, stock never below zero, one fulfillment per session and one order lease.');
} finally {
  await admin.end();
  await server.stop();
  await rm(dir, { recursive: true, force: true });
}
