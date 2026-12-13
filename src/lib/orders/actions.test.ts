import { beforeEach, expect, test, vi } from 'vitest';
import type Stripe from 'stripe';

const state = vi.hoisted(() => ({ admin: true, retrieve: vi.fn(), update: vi.fn(), revalidate: vi.fn(), emails: [] as unknown[][],
  // A simulated database lease shared by "every server instance" (take_order_lock).
  leases: new Map<string, string>(), lockError: null as unknown, audit: [] as unknown[][], released: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/security/audit', () => ({ logAdminAction: async (...args: unknown[]) => { state.audit.push(args); return true; } }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc: (name: string, args: Record<string, string>) => {
  const call = async () => {
    if (name === 'take_order_lock') {
      if (state.lockError) return { data: null, error: state.lockError };
      if (state.leases.has(args.p_order)) return { data: null, error: null };
      const holder = crypto.randomUUID(); state.leases.set(args.p_order, holder); return { data: holder, error: null };
    }
    if (name === 'release_order_lock' && state.leases.get(args.p_order) === args.p_holder) { state.leases.delete(args.p_order); state.released.push(args.p_order); }
    return { data: null, error: null };
  };
  const promise = call();
  return Object.assign(promise, { abortSignal: () => promise });
} }) }));
vi.mock('@/lib/dal', () => ({ getAdmin: async () => state.admin ? { id: 'admin' } : null }));
vi.mock('next/cache', () => ({ revalidatePath: state.revalidate }));
vi.mock('@/lib/checkout/stripe', () => ({ checkoutSettings: () => ({}), stripeClient: () => ({ checkout: { sessions: { retrieve: state.retrieve, update: state.update } } }) }));
vi.mock('@/lib/email/order-emails', () => ({ sendOrderStatusEmail: async (_stripe: unknown, id: string, status: string) => { state.emails.push([id, status]); return 'retry'; } }));
import { updateOrderStatus } from './actions';

const base = { id: 'cs_test_order', mode: 'payment', currency: 'cad', status: 'complete', payment_status: 'paid', livemode: false, metadata: { source: 'imaginne-lab-test' } } as unknown as Stripe.Checkout.Session;
let session: Stripe.Checkout.Session;
const input = { id: base.id, revision: 0, status: 'in_production', trackingNumber: '', estimatedDelivery: '' };
beforeEach(() => {
  state.admin = true; vi.clearAllMocks(); session = structuredClone(base);
  state.leases.clear(); state.lockError = null; state.audit = []; state.released = []; state.emails = [];
  state.retrieve.mockImplementation(async () => structuredClone(session));
  state.update.mockImplementation(async (_id: string, value: { metadata: Record<string, string> }) => { session.metadata = { ...session.metadata, ...value.metadata }; return session; });
});

test('non-admin callers cannot mutate or even retrieve an order', async () => {
  state.admin = false;
  expect(await updateOrderStatus(input)).toEqual({ ok: false, error: 'forbidden' });
  expect(state.retrieve).not.toHaveBeenCalled(); expect(state.update).not.toHaveBeenCalled();
});

test('validated status changes persist a revision and timestamp and refresh order pages', async () => {
  expect(await updateOrderStatus(input)).toEqual({ ok: true });
  expect(session.metadata).toMatchObject({ order_status: 'in_production', order_revision: '1' });
  expect(session.metadata?.order_at_in_production).toMatch(/^\d{4}-/);
  expect(state.revalidate).toHaveBeenCalledWith('/pt/orders/');
  expect(state.revalidate).toHaveBeenCalledWith('/pt/admin/orders/cs_test_order/');
});

test('concurrent stale edits cannot overwrite a newer update', async () => {
  const results = await Promise.all([updateOrderStatus(input), updateOrderStatus({ ...input, status: 'shipped' })]);
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect(results).toContainEqual({ ok: false, error: 'conflict' });
  expect(state.update).toHaveBeenCalledTimes(1);
});

test('unpaid, live and foreign integrations are not fulfillment targets', async () => {
  for (const changed of [{ payment_status: 'unpaid' }, { livemode: true }, { metadata: { source: 'other' } }]) {
    session = { ...structuredClone(base), ...changed } as Stripe.Checkout.Session;
    expect((await updateOrderStatus(input)).ok).toBe(false);
  }
  expect(state.update).not.toHaveBeenCalled();
});

test('completed stages cannot move backwards and unsafe tracking input is rejected', async () => {
  session.metadata = { ...session.metadata, order_status: 'delivered' };
  expect(await updateOrderStatus(input)).toMatchObject({ error: 'transition' });
  expect(await updateOrderStatus({ ...input, trackingNumber: 'https://attacker.test' })).toMatchObject({ error: 'invalid' });
  expect(state.update).not.toHaveBeenCalled();
});

test('the acting administrator is recorded on the order and in the audit trail', async () => {
  expect(await updateOrderStatus(input)).toEqual({ ok: true });
  expect(session.metadata?.order_by_in_production).toBe('admin');
  expect(state.audit).toEqual([['order_status', 'cs_test_order', { from: 'confirmed', to: 'in_production', revision: 1 }]]);
  expect(state.released).toEqual(['cs_test_order']);
});

test('a lease held by another server instance refuses the edit without touching Stripe', async () => {
  state.leases.set('cs_test_order', 'another-instance');
  expect(await updateOrderStatus(input)).toEqual({ ok: false, error: 'conflict' });
  expect(state.retrieve).not.toHaveBeenCalled(); expect(state.update).not.toHaveBeenCalled();
  expect(state.audit).toEqual([]);
});

test('an unavailable lease service fails closed', async () => {
  state.lockError = { code: '42501' };
  expect(await updateOrderStatus(input)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.update).not.toHaveBeenCalled();
});

test('a failed Stripe update still releases the lease and is not audited', async () => {
  state.update.mockRejectedValueOnce(new Error('network'));
  expect(await updateOrderStatus(input)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.leases.size).toBe(0);
  expect(state.audit).toEqual([]);
});

test('each new stage e-mails the buyer; saving does not depend on the e-mail, and the same stage again sends nothing', async () => {
  expect(await updateOrderStatus(input)).toEqual({ ok: true });
  expect(state.emails).toEqual([['cs_test_order', 'in_production']]);
  expect(await updateOrderStatus({ ...input, revision: 1, estimatedDelivery: '2026-12-30' })).toEqual({ ok: true });
  expect(state.emails).toHaveLength(1);
});
