import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// 20261216_email_budget, then 20261217_drop_email_budget, in a full PostgreSQL in memory (PGlite). Never touches the real backend.
// Usage: node tests-store/check-email-budget-migration.mjs <npm prefix with pglite>
if (!process.argv[2]) throw new Error('Provide the temporary npm prefix containing @electric-sql/pglite.');
const { PGlite } = createRequire(import.meta.url)(resolve(process.argv[2], 'node_modules/@electric-sql/pglite'));
const db = new PGlite();
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
async function fails(sql, code, message, params = []) {
  await assert.rejects(db.query(sql, params), (error) => { assert.equal(error.code, code, message + ' (' + error.message + ')'); return true; }, message);
}
const take = (daily, monthly, token) => rows('select public.take_email_slot($1, $2, $3) as ok', [daily, monthly, token]).then((result) => result[0].ok);

try {
  await db.exec(`
    create role anon; create role authenticated;
    grant usage on schema public to anon, authenticated;
    create table public.contact_gate (id boolean primary key, token_sha256 text not null);
    insert into public.contact_gate values (true, encode(sha256(convert_to('server-secret', 'UTF8')), 'hex'));
    create table public.security_events (id bigint generated always as identity primary key, at timestamptz not null default now(),
      kind text not null check (kind in ('login_throttled', 'webhook_rejected', 'payment_mismatch', 'oversold', 'refund', 'reservation_failed', 'mfa_enrolled')),
      details jsonb not null default '{}'::jsonb);
    create function public.login_gate_ok(p_token text) returns boolean language sql stable security definer set search_path = '' as $$
      select not exists (select 1 from public.contact_gate g where g.token_sha256 <> encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex'));
    $$;
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261216_email_budget.sql', import.meta.url), 'utf8'));
  // The new alert kind is accepted, an unknown one still refused.
  await db.exec(`insert into public.security_events (kind, details) values ('email_unsent', '{"email":"order_paid","reason":"limit"}')`);
  await fails("insert into public.security_events (kind) values ('anything')", '23514', 'unknown kinds stay refused');
  await db.exec('set role anon');

  // Only the site's server (token) may take a slot; nobody reads or fills the log directly.
  await fails('select public.take_email_slot(30, 800, null)', '42501', 'no token, no slot');
  await fails("select public.take_email_slot(30, 800, 'wrong')", '42501', 'wrong token, no slot');
  await fails('select * from public.email_sends', '42501', 'the log is not readable');
  await fails('insert into public.email_sends default values', '42501', 'the log is not writable');

  // The ceilings cannot be raised by the caller.
  await fails("select public.take_email_slot(41, 800, 'server-secret')", '22023', 'daily ceiling capped at 40');
  await fails("select public.take_email_slot(30, 1001, 'server-secret')", '22023', 'monthly ceiling capped at 1000');
  await fails("select public.take_email_slot(0, 800, 'server-secret')", '22023', 'zero is not a budget');

  // Exactly the daily budget, then no more.
  for (let i = 0; i < 3; i++) assert.equal(await take(3, 800, 'server-secret'), true, 'slot ' + (i + 1));
  assert.equal(await take(3, 800, 'server-secret'), false, 'the fourth in 24 hours is refused');

  // Rolling windows: yesterday's sends free the day but still count for the month.
  await db.exec('reset role');
  await db.exec("update public.email_sends set at = now() - interval '25 hours'");
  await db.exec('set role anon');
  assert.equal(await take(3, 800, 'server-secret'), true, 'a new 24-hour window');
  assert.equal(await take(30, 4, 'server-secret'), false, 'the monthly window still holds the older sends');

  // Very old rows are cleaned up as slots are taken.
  await db.exec('reset role');
  await db.exec("update public.email_sends set at = now() - interval '41 days'");
  await db.exec('set role anon');
  assert.equal(await take(3, 800, 'server-secret'), true, 'old sends no longer count');
  await db.exec('reset role');
  assert.equal((await rows('select count(*)::int as n from public.email_sends'))[0].n, 1, 'old rows deleted');

  // 20261217: the store stops counting its own e-mails (Resend's free plan stops by itself). The
  // counter and its log are gone, the 'email_unsent' alert kind stays.
  await db.exec(await readFile(new URL('../supabase/migrations/20261217_drop_email_budget.sql', import.meta.url), 'utf8'));
  assert.deepEqual(await rows("select proname from pg_proc where proname = 'take_email_slot'"), [], 'take_email_slot dropped');
  assert.deepEqual(await rows("select relname from pg_class where relname = 'email_sends'"), [], 'email_sends dropped');
  await db.exec(`insert into public.security_events (kind, details) values ('email_unsent', '{"email":"order_paid","reason":"limit"}')`);
  await fails("insert into public.security_events (kind) values ('anything')", '23514', 'unknown kinds still refused');
  // Running it again changes nothing.
  await db.exec(await readFile(new URL('../supabase/migrations/20261217_drop_email_budget.sql', import.meta.url), 'utf8'));
  console.log('email_budget and drop_email_budget migrations: all checks passed');
} finally {
  await db.close();
}
