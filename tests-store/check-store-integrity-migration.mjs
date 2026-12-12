import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// 20261213_store_integrity in a full PostgreSQL in memory (PGlite). Never touches the real
// backend. Usage: node tests-store/check-store-integrity-migration.mjs <npm prefix with pglite>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const migration = (name) => readFile(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');

const TOKEN = 'server-token-for-tests';
const ADMIN = '30000000-0000-4000-8000-00000000000a';
const CUSTOMER = '30000000-0000-4000-8000-00000000000c';
const LAMP = '10000000-0000-4000-8000-000000000001';
const VASE = '10000000-0000-4000-8000-000000000002';
const GHOST = '10000000-0000-4000-8000-0000000000ff';
const later = "now() + interval '30 minutes'";

// Acts as a role with a JWT: anon (no user), or a user at an assurance level.
async function as(role, uid = '', aal = '') {
  await db.exec('reset role');
  await db.query("select set_config('test.uid', $1, false), set_config('test.jwt', $2, false)",
    [uid, uid ? JSON.stringify({ sub: uid, role, aal }) : '']);
  await db.exec('set role ' + role);
}
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
async function fails(sql, params, code, message) {
  await assert.rejects(db.query(sql, params), (error) => { assert.equal(error.code, code, message + ' (' + error.message + ')'); return true; }, message);
}
const items = (...pairs) => JSON.stringify(pairs.map(([product_id, quantity]) => ({ product_id, quantity })));
const stock = async (id) => { await db.exec('reset role'); return (await one('select stock_quantity from public.products where id=$1', [id])).stock_quantity; };

try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('test.jwt', true), '')::jsonb $$;
    grant execute on all functions in schema auth to anon, authenticated;
    create table public.users (id uuid primary key, is_admin boolean not null default false);
    insert into public.users values ('${ADMIN}', true), ('${CUSTOMER}', false);
    create table public.products (id uuid primary key, stock_quantity integer);
    insert into public.products values ('${LAMP}', 3), ('${VASE}', null);
  `);
  await db.exec((await migration('20261212_contact_messages')).match(/create table if not exists public.contact_gate[\s\S]*?revoke all on public.contact_gate from public, anon, authenticated;/)[0]);
  await db.query("insert into public.contact_gate (id, token_sha256) values (true, encode(sha256(convert_to($1, 'UTF8')), 'hex'))", [TOKEN]);
  await db.exec(await migration('20261212_login_limits'));
  await db.exec(await migration('20261212_action_limits'));
  await db.exec(await migration('20261213_store_integrity'));

  // 1. MFA: only an administrator at aal2 is an administrator.
  await as('anon'); assert.equal((await one('select public.is_admin() v')).v, false, 'anon is not admin');
  await as('authenticated', ADMIN, 'aal1'); assert.equal((await one('select public.is_admin() v')).v, false, 'admin without MFA is refused');
  await as('authenticated', ADMIN, 'aal2'); assert.equal((await one('select public.is_admin() v')).v, true, 'admin with MFA is admin');
  await as('authenticated', CUSTOMER, 'aal2'); assert.equal((await one('select public.is_admin() v')).v, false, 'customer with MFA is not admin');
  await as('authenticated', ADMIN, ''); assert.equal((await one('select public.is_admin() v')).v, false, 'missing aal claim is refused');

  // MFA attempts are limited per account (10 in 10 minutes); the other limits are unchanged.
  await as('authenticated', ADMIN, 'aal1');
  for (let i = 0; i < 10; i++) assert.equal((await one("select public.take_action_slot('mfa_verify') v")).v, true, 'attempt ' + (i + 1));
  assert.equal((await one("select public.take_action_slot('mfa_verify') v")).v, false, 'eleventh attempt refused');
  assert.equal((await one("select public.take_action_slot('checkout') v")).v, true, 'other limits keep their own counters');
  await as('authenticated', CUSTOMER, 'aal1');
  assert.equal((await one("select public.take_action_slot('mfa_verify') v")).v, true, 'each account has its own counter');
  await fails("select public.take_action_slot('made_up')", [], '22023', 'unknown action');
  await as('anon');
  await fails("select public.take_action_slot('mfa_verify')", [], '42501', 'anon cannot count attempts');

  // 2. Security events: written only with the server token, read only by a verified admin.
  await as('anon');
  await fails("select public.note_security_event('refund', '{}'::jsonb)", [], '42501', 'event without token');
  await fails("select public.note_security_event('refund', '{}'::jsonb, 'wrong')", [], '42501', 'event with a wrong token');
  await db.query("select public.note_security_event('login_throttled', '{\"n\":1}'::jsonb, $1)", [TOKEN]);
  await fails("select public.note_security_event('made_up', '{}'::jsonb, $1)", [TOKEN], '23514', 'unknown kind');
  await fails("select public.note_security_event('refund', '[1]'::jsonb, $1)", [TOKEN], '23514', 'details must be an object');
  await fails('select * from public.security_events', [], '42501', 'anon reads no events');
  await as('authenticated', CUSTOMER, 'aal2'); assert.equal((await db.query('select * from public.security_events')).rows.length, 0, 'customer sees no events');
  await as('authenticated', ADMIN, 'aal1'); assert.equal((await db.query('select * from public.security_events')).rows.length, 0, 'admin without MFA sees no events');
  await as('authenticated', ADMIN, 'aal2'); assert.equal((await db.query('select * from public.security_events')).rows.length, 1, 'verified admin sees events');
  await fails("insert into public.security_events (kind) values ('refund')", [], '42501', 'no direct insert');
  await fails('delete from public.security_events', [], '42501', 'no delete');

  // Admin audit: append-only, actor is always the caller.
  await as('authenticated', CUSTOMER, 'aal2');
  await fails("select public.log_admin_action('order_status', 'cs_test_a')", [], '42501', 'customer cannot write audit');
  await as('authenticated', ADMIN, 'aal1');
  await fails("select public.log_admin_action('order_status', 'cs_test_a')", [], '42501', 'admin without MFA cannot write audit');
  await as('anon');
  await fails("select public.log_admin_action('order_status', 'cs_test_a')", [], '42501', 'anon cannot call audit');
  await as('authenticated', ADMIN, 'aal2');
  await db.query("select public.log_admin_action('order_status', 'cs_test_a', '{\"to\":\"shipped\"}'::jsonb)");
  const entry = await one('select actor, action, target, details from public.admin_audit');
  assert.deepEqual(entry, { actor: ADMIN, action: 'order_status', target: 'cs_test_a', details: { to: 'shipped' } });
  await fails("select public.log_admin_action('Bad Action!', '')", [], '23514', 'action names are checked');
  await fails('update public.admin_audit set action = $1', ['x_y_z'], '42501', 'audit cannot be edited');
  await fails('delete from public.admin_audit', [], '42501', 'audit cannot be deleted');
  await fails(`insert into public.admin_audit (actor, action) values ('${CUSTOMER}', 'fake')`, [], '42501', 'audit cannot be forged');

  // 3. Reservations.
  await as('anon');
  await fails(`select public.reserve_stock('cs_test_s1', $1::jsonb, ${later})`, [items([LAMP, 2])], '42501', 'reserve without token');
  assert.equal((await one(`select public.reserve_stock('cs_test_s1', $1::jsonb, ${later}, $2) v`, [items([LAMP, 2]), TOKEN])).v, true, 'first hold');
  assert.equal((await one(`select public.reserve_stock('cs_test_s1', $1::jsonb, ${later}, $2) v`, [items([LAMP, 2]), TOKEN])).v, true, 'retried hold');
  assert.equal((await one(`select public.reserve_stock('cs_test_s2', $1::jsonb, ${later}, $2) v`, [items([LAMP, 1], [LAMP, 1]), TOKEN])).v, false, 'two units left after a hold of two out of three (lines merged)');
  assert.equal((await one(`select public.reserve_stock('cs_test_s2', $1::jsonb, ${later}, $2) v`, [items([LAMP, 1], [VASE, 5]), TOKEN])).v, true, 'one unit fits; no-stock product is not held');
  await db.exec('reset role');
  assert.deepEqual((await db.query('select session_id, quantity from public.stock_reservations order by session_id')).rows,
    [{ session_id: 'cs_test_s1', quantity: 2 }, { session_id: 'cs_test_s2', quantity: 1 }], 'holds kept, nothing for the failed attempt, none for null stock');
  assert.equal((await one("select count(*)::int n from public.security_events where kind = 'reservation_failed'")).n, 1, 'failed hold raises an event');
  await as('anon');
  assert.equal((await one(`select public.reserve_stock('cs_test_s3', $1::jsonb, ${later}, $2) v`, [items([LAMP, 1]), TOKEN])).v, false, 'stock fully held');
  await db.exec("reset role; update public.stock_reservations set expires_at = now() - interval '1 minute' where session_id = 'cs_test_s1'");
  await as('anon');
  assert.equal((await one(`select public.reserve_stock('cs_test_s3', $1::jsonb, ${later}, $2) v`, [items([LAMP, 2]), TOKEN])).v, true, 'expired hold no longer counts');
  for (const [bad, label] of [['[]', 'empty'], ['{}', 'not an array'], [JSON.stringify([{ product_id: LAMP }]), 'missing quantity'],
    [items([LAMP, 0]), 'zero'], [items([LAMP, 100]), '100'], [items([LAMP, 2.5]), 'fraction'], [JSON.stringify([{ product_id: LAMP, quantity: '2' }]), 'string quantity'],
    [items(['not-a-uuid', 1]), 'bad id'], [JSON.stringify([{ product_id: LAMP, quantity: -1 }]), 'negative'],
    [JSON.stringify(Array.from({ length: 51 }, () => ({ product_id: LAMP, quantity: 1 }))), '51 lines']]) {
    await fails(`select public.reserve_stock('cs_test_bad', $1::jsonb, ${later}, $2)`, [bad, TOKEN], '22023', 'invalid items: ' + label);
  }
  await fails(`select public.reserve_stock('cs_test_bad', $1::jsonb, ${later}, $2)`, [items([GHOST, 1]), TOKEN], '22023', 'unknown product');
  await fails("select public.reserve_stock('cs_test_bad', $1::jsonb, now() - interval '1 second', $2)", [items([LAMP, 1]), TOKEN], '22023', 'expiry in the past');
  await fails("select public.reserve_stock('cs_test_bad', $1::jsonb, now() + interval '3 days', $2)", [items([LAMP, 1]), TOKEN], '22023', 'expiry too far');
  await fails(`select public.reserve_stock('not_a_session', $1::jsonb, ${later}, $2)`, [items([LAMP, 1]), TOKEN], '22023', 'bad session id');
  await fails('select * from public.stock_reservations', [], '42501', 'anon cannot read holds');
  await db.query("select public.extend_reservation('cs_test_s3', now() + interval '7 days', $1)", [TOKEN]);
  await fails("select public.extend_reservation('cs_test_s3', now() + interval '30 days', $1)", [TOKEN], '22023', 'extension limit');
  await fails("select public.extend_reservation('cs_test_s3', now() + interval '7 days')", [], '42501', 'extend without token');
  await db.exec('reset role');
  assert.ok((await one("select expires_at > now() + interval '6 days' v from public.stock_reservations where session_id='cs_test_s3'")).v, 'extended');
  await as('anon');
  await fails("select public.release_reservation('cs_test_s2')", [], '42501', 'release without token');
  await db.query("select public.release_reservation('cs_test_s2', $1)", [TOKEN]);
  await db.exec('reset role');
  assert.equal((await one("select count(*)::int n from public.stock_reservations where session_id='cs_test_s2'")).n, 0, 'released');

  // Fulfillment: once per session; stock decremented; hold removed.
  await as('anon');
  const fulfill = (session, list, amount = 1000, currency = 'cad', token = TOKEN) =>
    one('select public.fulfill_checkout($1, $2, $3, $4, $5::jsonb, $6) v', [session, CUSTOMER, amount, currency, list, token]);
  await fails('select public.fulfill_checkout($1, $2, 1000, $3, $4::jsonb)', ['cs_test_s3', CUSTOMER, 'cad', items([LAMP, 2])], '42501', 'fulfill without token');
  assert.equal((await fulfill('cs_test_s3', items([LAMP, 2], [VASE, 1]))).v, 'fulfilled');
  assert.equal(await stock(LAMP), 1, 'stock 3 - 2');
  assert.equal(await stock(VASE), null, 'no-stock product untouched');
  assert.equal((await one("select count(*)::int n from public.stock_reservations where session_id='cs_test_s3'")).n, 0, 'hold consumed');
  await as('anon');
  assert.equal((await fulfill('cs_test_s3', items([LAMP, 2]))).v, 'duplicate', 'repeated event');
  assert.equal(await stock(LAMP), 1, 'repeated event does not decrement again');
  await as('anon');
  await fails('select public.fulfill_checkout($1, $2, 1000, $3, $4::jsonb, $5)', ['cs_test_s5', CUSTOMER, 'usd', items([LAMP, 1]), TOKEN], '22023', 'other currency');
  await fails('select public.fulfill_checkout($1, $2, -1, $3, $4::jsonb, $5)', ['cs_test_s5', CUSTOMER, 'cad', items([LAMP, 1]), TOKEN], '22023', 'negative amount');
  await fails('select public.fulfill_checkout($1, $2, 1000, $3, $4::jsonb, $5)', ['cs_test_s5', CUSTOMER, 'cad', items([LAMP, 0]), TOKEN], '22023', 'invalid items');
  await db.exec('reset role');
  assert.equal((await one("select count(*)::int n from public.fulfilled_orders where session_id='cs_test_s5'")).n, 0, 'invalid fulfillment leaves nothing behind');
  await as('anon');
  assert.equal((await fulfill('cs_test_s6', items([LAMP, 2]))).v, 'oversold', 'more sold than in stock');
  assert.equal(await stock(LAMP), 0, 'stock never negative');
  assert.equal((await one("select oversold from public.fulfilled_orders where session_id='cs_test_s6'")).oversold, true);
  assert.equal((await one("select count(*)::int n from public.security_events where kind='oversold'")).n, 1, 'oversell alert');
  await as('anon');
  await fails('select * from public.fulfilled_orders', [], '42501', 'anon cannot read orders');
  await as('authenticated', CUSTOMER, 'aal2');
  assert.equal((await db.query('select * from public.fulfilled_orders')).rows.length, 0, 'customer reads no fulfillment rows');
  await as('authenticated', ADMIN, 'aal2');
  assert.equal((await db.query('select * from public.fulfilled_orders')).rows.length, 2, 'verified admin reads them');

  // Refunds: cumulative, never decreasing, unknown until fulfilled.
  await as('anon');
  const refund = (session, cents, token = TOKEN) => one('select public.record_refund($1, $2, $3) v', [session, cents, token]);
  await fails('select public.record_refund($1, 100)', ['cs_test_s3'], '42501', 'refund without token');
  assert.equal((await refund('cs_test_unknown', 100)).v, 'unknown', 'refund before fulfillment is retried later');
  assert.equal((await refund('cs_test_s3', 400)).v, 'partial');
  assert.equal((await refund('cs_test_s3', 300)).v, 'unchanged', 'late older event does not lower the refund');
  assert.equal((await refund('cs_test_s3', 1000)).v, 'full');
  await fails('select public.record_refund($1, 1001, $2)', ['cs_test_s3', TOKEN], '22023', 'refund above the total');
  await fails('select public.record_refund($1, -5, $2)', ['cs_test_s3', TOKEN], '22023', 'negative refund');
  await db.exec('reset role');
  assert.equal((await one("select refunded_cents from public.fulfilled_orders where session_id='cs_test_s3'")).refunded_cents, 1000);

  // 4. Order lease.
  await as('anon');
  await fails("select public.take_order_lock('cs_test_o1')", [], '42501', 'anon cannot lock');
  await as('authenticated', CUSTOMER, 'aal2');
  await fails("select public.take_order_lock('cs_test_o1')", [], '42501', 'customer cannot lock');
  await as('authenticated', ADMIN, 'aal1');
  await fails("select public.take_order_lock('cs_test_o1')", [], '42501', 'admin without MFA cannot lock');
  await as('authenticated', ADMIN, 'aal2');
  const first = (await one("select public.take_order_lock('cs_test_o1') v")).v;
  assert.match(first, /^[0-9a-f-]{36}$/);
  assert.equal((await one("select public.take_order_lock('cs_test_o1') v")).v, null, 'second editor waits');
  await db.query("select public.release_order_lock('cs_test_o1', gen_random_uuid())");
  assert.equal((await one("select public.take_order_lock('cs_test_o1') v")).v, null, 'a stranger cannot release the lease');
  await db.query("select public.release_order_lock('cs_test_o1', $1)", [first]);
  const second = (await one("select public.take_order_lock('cs_test_o1') v")).v;
  assert.ok(second && second !== first, 'released lease can be taken');
  await db.exec("reset role; update public.order_locks set expires_at = now() - interval '1 second'");
  await as('authenticated', ADMIN, 'aal2');
  assert.ok((await one("select public.take_order_lock('cs_test_o1') v")).v, 'expired lease is taken over');
  await fails("select public.take_order_lock('bad id')", [], '23514', 'order id checked');
  await fails('select * from public.order_locks', [], '42501', 'leases are not readable');

  console.log('Store integrity migration passed: MFA-gated admin, server-only events, append-only audit, holds, single fulfillment, oversell alert, cumulative refunds and shared order lease.');
} finally {
  await db.close();
}
