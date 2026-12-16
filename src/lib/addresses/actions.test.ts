import { beforeEach, expect, test, vi } from 'vitest';

// The saved-address actions against a simulated session and database: nothing reaches Supabase.
const state = vi.hoisted(() => ({ closed: false,
  user: { id: '20000000-0000-4000-8000-000000000001' } as { id: string } | null,
  calls: [] as { op: string; table: string; payload?: unknown; filters: [string, unknown][] }[],
  answer: { data: null as unknown, error: null as { code?: string } | null },
  list: [] as unknown[],
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/dal', () => ({ getCurrentUser: async () => state.user, siteOpen: async () => !state.closed }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const call = { op: 'select', table, payload: undefined as unknown, filters: [] as [string, unknown][] };
      state.calls.push(call);
      const builder = {
        insert: (payload: unknown) => { Object.assign(call, { op: 'insert', payload }); return builder; },
        update: (payload: unknown) => { Object.assign(call, { op: 'update', payload }); return builder; },
        delete: () => { call.op = 'delete'; return builder; },
        select: () => builder, order: () => builder,
        eq: (column: string, value: unknown) => { call.filters.push([column, value]); return builder; },
        limit: async () => ({ data: state.list, error: null }),
        single: async () => state.answer, maybeSingle: async () => state.answer,
        then: (resolve: (value: unknown) => void) => resolve(state.answer),
      };
      return builder;
    },
  }),
}));

import { deleteAddress, saveAddress } from './actions';

const address = { name: '  Ana Souza ', line1: '123 Main Street', line2: '', city: 'Vancouver', province: 'BC', postalCode: 'v6b 1a1' };
const row = { id: '60000000-0000-4000-8000-000000000001', name: 'Ana Souza', line1: '123 Main Street', line2: '', city: 'Vancouver', province: 'BC', postal_code: 'V6B1A1' };

beforeEach(() => {
  Object.assign(state, { closed: false, user: { id: '20000000-0000-4000-8000-000000000001' }, calls: [], answer: { data: row, error: null }, list: [row] });
});

test('a new address is validated, normalised and inserted without any owner field', async () => {
  const result = await saveAddress({ address });
  expect(result).toEqual({ ok: true, address: { id: row.id, name: 'Ana Souza', line1: '123 Main Street', line2: '', city: 'Vancouver', province: 'BC', postalCode: 'V6B1A1' },
    addresses: [expect.objectContaining({ id: row.id })] });
  const write = state.calls.find((call) => call.op === 'insert');
  expect(write?.payload).toEqual({ name: 'Ana Souza', line1: '123 Main Street', line2: '', city: 'Vancouver', province: 'BC', postal_code: 'V6B1A1' });
  expect(JSON.stringify(write?.payload)).not.toContain('user_id');
});

test('a change targets that one id; an id the database does not return is not found', async () => {
  await saveAddress({ id: row.id, address });
  expect(state.calls.find((call) => call.op === 'update')?.filters).toEqual([['id', row.id]]);
  state.answer = { data: null, error: null };
  expect(await saveAddress({ id: row.id, address })).toEqual({ ok: false, error: 'notFound' });
});

test('bad input, extra fields and signed-out callers are refused before any write', async () => {
  for (const input of [{ address: { ...address, postalCode: 'M5V 3L9' } }, { address: { ...address, line1: 'Main Street' } },
    { address, user_id: 'x' }, { id: 'not-a-uuid', address }, null]) {
    expect(await saveAddress(input)).toEqual({ ok: false, error: 'invalid' });
  }
  state.user = null;
  expect(await saveAddress({ address })).toEqual({ ok: false, error: 'signIn' });
  expect(await deleteAddress(row.id)).toEqual({ ok: false, error: 'signIn' });
  expect(await deleteAddress('1; drop table')).toEqual({ ok: false, error: 'invalid' });
  expect(state.calls.filter((call) => call.op !== 'select')).toHaveLength(0);
});

test('the database limit and failures come back as plain errors', async () => {
  state.answer = { data: null, error: { code: '54000' } };
  expect(await saveAddress({ address })).toEqual({ ok: false, error: 'limit' });
  state.answer = { data: null, error: { code: '42501' } };
  expect(await saveAddress({ address })).toEqual({ ok: false, error: 'unavailable' });
  expect(await deleteAddress(row.id)).toEqual({ ok: false, error: 'unavailable' });
});

test('removing returns the list that is left', async () => {
  state.answer = { data: null, error: null }; state.list = [];
  expect(await deleteAddress(row.id)).toEqual({ ok: true, addresses: [] });
  expect(state.calls.find((call) => call.op === 'delete')?.filters).toEqual([['id', row.id]]);
});

test('under maintenance a signed-in customer can neither save nor remove an address', async () => {
  state.closed = true;
  expect(await saveAddress({ address })).toEqual({ ok: false, error: 'unavailable' });
  expect(await deleteAddress(row.id)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.calls.filter((call) => call.op !== 'select')).toHaveLength(0);
});
