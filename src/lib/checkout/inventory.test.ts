import { expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ calls: [] as { name: string; args: Record<string, unknown> }[], answer: { data: true, error: null } as { data: unknown; error: unknown }, throws: false }));
vi.mock('server-only', () => ({}));
// Like the real client, rpc needs its `this` (a detached call broke checkout once).
vi.mock('@/lib/supabase/server', () => {
  class Client {
    rest = { calls: state.calls };
    rpc(name: string, args: Record<string, unknown>) {
      if (state.throws) throw new Error('offline');
      this.rest.calls.push({ name, args });
      return { abortSignal: async () => state.answer };
    }
  }
  return { createClient: async () => new Client() };
});
import { checkoutExpiry, fulfillCheckout, recordRefund, releaseReservation, reserveStock, stockItems } from './inventory';

test('the hold ends with the session: 30 to 35 minutes, the same for a quick retry', () => {
  const now = Date.parse('2026-12-13T12:00:10Z');
  const expiry = checkoutExpiry(now).getTime();
  expect(expiry - now).toBeGreaterThanOrEqual(30 * 60_000);
  expect(expiry - now).toBeLessThanOrEqual(36 * 60_000);
  expect(expiry % (5 * 60_000)).toBe(0);
  expect(checkoutExpiry(now + 20_000).getTime()).toBe(expiry);
});

test('every inventory call carries the server token and only the given values', async () => {
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', 'server-token');
  state.calls = [];
  await reserveStock('cs_test_a', [{ product_id: 'p', quantity: 2 }], new Date('2026-12-13T12:35:00Z'));
  await fulfillCheckout('cs_test_a', 'u', 1000, 'cad', [{ product_id: 'p', quantity: 2 }]);
  await recordRefund('cs_test_a', 500);
  await releaseReservation('cs_test_a');
  expect(state.calls).toEqual([
    { name: 'reserve_stock', args: { p_session: 'cs_test_a', p_items: [{ product_id: 'p', quantity: 2 }], p_expires_at: '2026-12-13T12:35:00.000Z', p_token: 'server-token' } },
    { name: 'fulfill_checkout', args: { p_session: 'cs_test_a', p_user: 'u', p_amount: 1000, p_currency: 'cad', p_items: [{ product_id: 'p', quantity: 2 }], p_token: 'server-token' } },
    { name: 'record_refund', args: { p_session: 'cs_test_a', p_refunded_cents: 500, p_token: 'server-token' } },
    { name: 'release_reservation', args: { p_session: 'cs_test_a', p_token: 'server-token' } },
  ]);
  vi.unstubAllEnvs();
});

test('database errors and outages are reported as failures, never as success', async () => {
  state.answer = { data: null, error: { code: '42501' } };
  expect(await reserveStock('cs_test_a', [], new Date())).toEqual({ ok: false });
  state.throws = true;
  expect(await fulfillCheckout('cs_test_a', null, 1, 'cad', [])).toEqual({ ok: false });
  state.throws = false;
  state.answer = { data: 'duplicate', error: null };
  expect(await fulfillCheckout('cs_test_a', null, 1, 'cad', [])).toEqual({ ok: true, value: 'duplicate' });
});

test('colour lines of one product are held and sold together', () => {
  expect(stockItems([{ id: 'a', quantity: 1 }, { id: 'b', quantity: 3 }, { id: 'a', quantity: 2 }]))
    .toEqual([{ product_id: 'a', quantity: 3 }, { product_id: 'b', quantity: 3 }]);
});
