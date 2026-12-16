import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: false, calls: [] as unknown[][], answer: { data: [{ id: 'x' }], error: null } as { data: unknown; error: { code?: string } | null }, revalidated: 0, audit: [] as unknown[][] }));
vi.mock('@/lib/security/audit', () => ({ logAdminAction: async (...args: unknown[]) => { state.audit.push(args); return true; } }));
vi.mock('next/cache', () => ({ revalidatePath: () => { state.revalidated += 1; } }));
vi.mock('@/lib/dal', () => ({ getAdmin: async () => state.admin ? { id: 'admin' } : null }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: (table: string) => {
  const query = {
    update(value: unknown) { state.calls.push(['update', table, value]); return query; },
    delete() { state.calls.push(['delete', table]); return query; },
    eq(field: string, value: unknown) { state.calls.push(['eq', field, value]); return query; },
    select: async () => state.answer,
  };
  return query;
} }) }));

import { deleteContactMessage, setContactMessageHandled } from './admin-actions';

const ID = '0b1c2d3e-0000-4000-8000-000000000009';
beforeEach(() => Object.assign(state, { admin: true, calls: [], answer: { data: [{ id: ID }], error: null }, revalidated: 0, audit: [] }));

test('visitors and non-administrators cannot change or delete messages', async () => {
  state.admin = false;
  expect(await setContactMessageHandled(ID, true)).toEqual({ ok: false, code: 'unauthorized' });
  expect(await deleteContactMessage(ID)).toEqual({ ok: false, code: 'unauthorized' });
  expect(state.calls).toEqual([]);
});

test('input is validated before the database', async () => {
  for (const [id, handled] of [['1 or 1=1', true], [ID, 'true'], [null, false]] as const) expect(await setContactMessageHandled(id, handled)).toEqual({ ok: false, code: 'invalid' });
  expect(await deleteContactMessage('../x')).toEqual({ ok: false, code: 'invalid' });
  expect(state.calls).toEqual([]);
});

test('an administrator updates only the handled flag of one message, and deletes one message', async () => {
  expect(await setContactMessageHandled(ID, true)).toEqual({ ok: true });
  expect(state.calls).toEqual([['update', 'contact_messages', { handled: true }], ['eq', 'id', ID]]);
  state.calls = [];
  expect(await deleteContactMessage(ID)).toEqual({ ok: true });
  expect(state.calls).toEqual([['delete', 'contact_messages'], ['eq', 'id', ID]]);
  expect(state.revalidated).toBe(2);
  expect(state.audit).toEqual([['message_handled', ID, { handled: true }], ['message_delete', ID, { photos: 0 }]]);
});

test('missing rows and RLS refusals become short codes', async () => {
  state.answer = { data: [], error: null };
  expect(await setContactMessageHandled(ID, false)).toEqual({ ok: false, code: 'not_found' });
  state.answer = { data: null, error: { code: '42501' } };
  expect(await deleteContactMessage(ID)).toEqual({ ok: false, code: 'unauthorized' });
  state.answer = { data: null, error: { code: 'XX000' } };
  expect(await deleteContactMessage(ID)).toEqual({ ok: false, code: 'failed' });
  expect(state.audit).toEqual([]);
});
