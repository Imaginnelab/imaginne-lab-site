import { beforeEach, expect, test, vi } from 'vitest';
import type Stripe from 'stripe';

// Verified Stripe events against a simulated Stripe and database: nothing leaves the process.
const state = vi.hoisted(() => ({
  calls: [] as unknown[][], events: [] as unknown[][],
  fulfill: { ok: true, value: 'fulfilled' } as { ok: boolean; value?: string },
  refund: { ok: true, value: 'partial' } as { ok: boolean; value?: string },
  simple: { ok: true, value: null } as { ok: boolean; value?: null },
  email: 'sent' as string, emails: [] as unknown[][],
  coupon: { ok: true, value: 'none' } as { ok: boolean; value?: string },
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async (...args: unknown[]) => { state.events.push(args); } }));
vi.mock('./inventory', () => ({
  fulfillCheckout: async (...args: unknown[]) => { state.calls.push(['fulfill', ...args]); return state.fulfill; },
  recordRefund: async (...args: unknown[]) => { state.calls.push(['refund', ...args]); return state.refund; },
  releaseReservation: async (...args: unknown[]) => { state.calls.push(['release', ...args]); return state.simple; },
  extendReservation: async (...args: unknown[]) => { state.calls.push(['extend', args[0]]); return state.simple; },
}));
vi.mock('@/lib/email/order-emails', () => ({
  sendOrderPaidEmail: async (_stripe: unknown, session: { id: string }) => { state.emails.push(['paid', session.id]); return state.email; },
  sendOrderRefundEmail: async (_stripe: unknown, session: { id: string }, amount: number, total: number) => { state.emails.push(['refund', session.id, amount, total]); return state.email; },
}));
vi.mock('./coupons', async (original) => ({
  ...(await original<typeof import('./coupons')>()),
  confirmCoupon: async (...args: unknown[]) => { state.calls.push(['coupon', ...args]); return state.coupon; },
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => { throw Error('No database in this test'); } }));
import { handleStoreEvent, reconcile } from './fulfillment';

const USER = '20000000-0000-4000-8000-000000000001';
const LAMP = '10000000-0000-4000-8000-000000000001';
const VASE = '10000000-0000-4000-8000-000000000002';
const paid = (): Stripe.Checkout.Session => ({
  id: 'cs_test_paid', mode: 'payment', livemode: false, status: 'complete', payment_status: 'paid', currency: 'cad',
  amount_total: 11475, client_reference_id: USER, metadata: { source: 'imaginne-lab-test' }, shipping_cost: { amount_total: 1500 },
} as unknown as Stripe.Checkout.Session);
const line = (product: string, quantity: number, amount: number, extra: Record<string, unknown> = {}) =>
  ({ currency: 'cad', quantity, amount_total: amount, price: { product: { id: 'prod_x', metadata: { product_id: product } } }, ...extra }) as unknown as Stripe.LineItem;

let session: Stripe.Checkout.Session;
let lines: Stripe.LineItem[];
let listed: Stripe.Checkout.Session[];
const stripe = {
  checkout: { sessions: {
    retrieve: vi.fn(async () => structuredClone(session)),
    listLineItems: vi.fn(async () => ({ data: lines, has_more: false })),
    list: vi.fn(async () => ({ data: listed })),
    update: vi.fn(async () => ({})),
  } },
} as unknown as Pick<Stripe, 'checkout'>;
const event = (type: string, object: Record<string, unknown> = { id: 'cs_test_paid' }) => ({ id: 'evt_1', type, livemode: false, data: { object } }) as unknown as Stripe.Event;

beforeEach(() => {
  vi.clearAllMocks();
  session = paid();
  // Two lamps (99.80) and a free vase, plus 15.00 shipping.
  lines = [line(LAMP, 2, 9980), line(VASE, 1, 0)];
  session.amount_total = 9980 + 1500;
  listed = [session];
  Object.assign(state, { email: 'sent', emails: [], calls: [], events: [], fulfill: { ok: true, value: 'fulfilled' }, refund: { ok: true, value: 'partial' }, simple: { ok: true, value: null }, coupon: { ok: true, value: 'none' } });
});

test('a paid session is read again from Stripe, reconciled and fulfilled once', async () => {
  const answer = await handleStoreEvent(stripe, event('checkout.session.completed', { id: 'cs_test_paid', payment_status: 'unpaid' }));
  expect(answer).toEqual({ status: 200, body: { received: true, status: 'paid', fulfillment: 'fulfilled' } });
  expect(stripe.checkout.sessions.retrieve).toHaveBeenCalledWith('cs_test_paid');
  expect(state.calls).toEqual([['coupon', 'cs_test_paid', 0, null],
    ['fulfill', 'cs_test_paid', USER, 11480, 'cad', [{ product_id: LAMP, quantity: 2 }, { product_id: VASE, quantity: 1 }]]]);
});

const COUPON = 'il-30000000-0000-4000-8000-000000000001';
const discounted = (extra: Record<string, unknown> = {}) => {
  // 10.00 off the lamps: the line carries its share, the session the total discount.
  lines = [line(LAMP, 2, 8980), line(VASE, 1, 0)];
  Object.assign(session, { amount_total: 8980 + 1500, total_details: { amount_discount: 1000, amount_shipping: 1500, amount_tax: 0 },
    discounts: [{ coupon: COUPON, promotion_code: null }] }, extra);
};

test('a coupon order is fulfilled only after the database confirms the exact discount it held', async () => {
  discounted();
  state.coupon = { ok: true, value: 'confirmed' };
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body).toMatchObject({ status: 'paid', fulfillment: 'fulfilled' });
  expect(state.calls[0]).toEqual(['coupon', 'cs_test_paid', 1000, COUPON]);
  expect(state.calls[1][0]).toBe('fulfill');
  // A repeated delivery: the use was already counted, the order is not fulfilled twice.
  state.calls = []; state.coupon = { ok: true, value: 'duplicate' }; state.fulfill = { ok: true, value: 'duplicate' };
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body).toMatchObject({ fulfillment: 'duplicate' });
});

test('discounts the store did not hold are refused and never fulfilled', async () => {
  const cases: [string, Record<string, unknown>][] = [
    ['promotion code typed on Stripe', { discounts: [{ coupon: COUPON, promotion_code: 'promo_1' }] }],
    ['coupon not made by this store', { discounts: [{ coupon: 'FREE100', promotion_code: null }] }],
    ['two discounts', { discounts: [{ coupon: COUPON }, { coupon: COUPON }] }],
    ['discount without a coupon', { discounts: [] }],
  ];
  for (const [label, extra] of cases) {
    session = paid(); discounted(extra);
    state.calls = []; state.events = [];
    expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body, label).toMatchObject({ status: 'mismatch' });
    expect(state.calls, label).toEqual([]);
    expect(state.events[0]?.[0], label).toBe('payment_mismatch');
  }
  // The database's own check: another amount or coupon than the one held for this session.
  session = paid(); discounted(); state.calls = []; state.events = [];
  state.coupon = { ok: true, value: 'mismatch' };
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body).toMatchObject({ status: 'mismatch' });
  expect(state.calls.map((call) => call[0])).toEqual(['coupon']);
  // A database failure asks Stripe to send the event again.
  state.coupon = { ok: false };
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).status).toBe(500);
});

test('repeated deliveries and oversold stock are acknowledged, never fulfilled twice', async () => {
  state.fulfill = { ok: true, value: 'duplicate' };
  expect((await handleStoreEvent(stripe, event('checkout.session.async_payment_succeeded'))).body).toMatchObject({ fulfillment: 'duplicate' });
  state.fulfill = { ok: true, value: 'oversold' };
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body).toMatchObject({ fulfillment: 'oversold' });
});

test('a database failure answers 500 so Stripe sends the event again', async () => {
  state.fulfill = { ok: false };
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).status).toBe(500);
  stripe.checkout.sessions.retrieve = vi.fn(async () => { throw new Error('network'); }) as never;
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).status).toBe(500);
  stripe.checkout.sessions.retrieve = vi.fn(async () => structuredClone(session)) as never;
});

test('a payload that claims payment is not trusted: the session read from Stripe decides', async () => {
  session.payment_status = 'unpaid';
  const answer = await handleStoreEvent(stripe, event('checkout.session.completed', { id: 'cs_test_paid', payment_status: 'paid' }));
  expect(answer.body).toMatchObject({ status: 'pending' });
  expect(state.calls).toEqual([['extend', 'cs_test_paid']]);
});

test('amount, currency, buyer or item mismatches are reported and never fulfilled', async () => {
  const cases: [string, () => void][] = [
    ['total differs from lines + shipping', () => { session.amount_total = 1; }],
    ['other currency', () => { session.currency = 'usd'; }],
    ['live session', () => { session.livemode = true; }],
    ['no buyer', () => { session.client_reference_id = null; }],
    ['line in another currency', () => { lines[0] = { ...lines[0], currency: 'usd' } as Stripe.LineItem; }],
    ['line without product id', () => { lines[0] = { ...lines[0], price: { product: { metadata: {} } } } as unknown as Stripe.LineItem; }],
    ['line with a forged product id', () => { lines[0] = { ...lines[0], price: { product: { metadata: { product_id: "1' or '1'='1" } } } } as unknown as Stripe.LineItem; }],
    ['quantity over the limit', () => { lines[0] = { ...lines[0], quantity: 100 } as Stripe.LineItem; }],
  ];
  for (const [label, change] of cases) {
    session = paid(); session.amount_total = 11480;
    lines = [line(LAMP, 2, 9980), line(VASE, 1, 0)];
    change();
    state.calls = []; state.events = [];
    const answer = await handleStoreEvent(stripe, event('checkout.session.completed'));
    // A live session is not a store session at all; everything else is an alert.
    if (label === 'live session') { expect(answer.body, label).toMatchObject({ ignored: true }); continue; }
    expect(answer.body, label).toMatchObject({ status: 'mismatch' });
    expect(state.calls, label).toEqual([]);
    expect(state.events[0]?.[0], label).toBe('payment_mismatch');
  }
});

test('more than one page of line items is never fulfilled from a partial list', async () => {
  stripe.checkout.sessions.listLineItems = vi.fn(async () => ({ data: lines, has_more: true })) as never;
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body).toMatchObject({ status: 'mismatch' });
  stripe.checkout.sessions.listLineItems = vi.fn(async () => ({ data: lines, has_more: false })) as never;
});

test('expired and failed sessions release their hold; delayed payments keep it', async () => {
  session = { ...paid(), status: 'expired', payment_status: 'unpaid' } as Stripe.Checkout.Session;
  expect((await handleStoreEvent(stripe, event('checkout.session.expired'))).body).toMatchObject({ status: 'expired' });
  session = { ...paid(), payment_status: 'unpaid' } as Stripe.Checkout.Session;
  expect((await handleStoreEvent(stripe, event('checkout.session.async_payment_failed'))).body).toMatchObject({ status: 'failed' });
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body).toMatchObject({ status: 'pending' });
  expect(state.calls).toEqual([['release', 'cs_test_paid'], ['release', 'cs_test_paid'], ['extend', 'cs_test_paid']]);
  state.simple = { ok: false };
  expect((await handleStoreEvent(stripe, event('checkout.session.expired'))).status).toBe(500);
});

test('sessions from other integrations, other modes and live mode are ignored', async () => {
  for (const change of [{ metadata: { source: 'other' } }, { mode: 'subscription' }, { livemode: true }]) {
    session = { ...paid(), ...change } as Stripe.Checkout.Session;
    expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).body).toMatchObject({ ignored: true });
  }
  expect((await handleStoreEvent(stripe, event('checkout.session.completed', { id: 'cs_live_x' }))).body).toMatchObject({ ignored: true });
  expect((await handleStoreEvent(stripe, event('customer.created'))).body).toEqual({ received: true });
  expect(state.calls).toEqual([]);
});

test('refunds are recorded cumulatively and shown on the order; early refunds are retried', async () => {
  session.metadata = { source: 'imaginne-lab-test' };
  const charge = { id: 'ch_1', livemode: false, payment_intent: 'pi_1', amount_refunded: 500 };
  expect((await handleStoreEvent(stripe, event('charge.refunded', charge))).body).toMatchObject({ status: 'refund', refund: 'partial' });
  expect(stripe.checkout.sessions.list).toHaveBeenCalledWith({ payment_intent: 'pi_1', limit: 1 });
  expect(state.calls).toEqual([['refund', 'cs_test_paid', 500]]);
  expect(stripe.checkout.sessions.update).toHaveBeenCalledWith('cs_test_paid', { metadata: { order_refunded_cents: '500' } }, { idempotencyKey: 'order-refund-cs_test_paid-500' });
  vi.mocked(stripe.checkout.sessions.update).mockClear();
  // An older, smaller amount arriving late changes nothing.
  state.refund = { ok: true, value: 'unchanged' };
  await handleStoreEvent(stripe, event('charge.refunded', { ...charge, amount_refunded: 300 }));
  expect(stripe.checkout.sessions.update).not.toHaveBeenCalled();
  state.refund = { ok: true, value: 'unknown' };
  expect((await handleStoreEvent(stripe, event('charge.refunded', charge))).status).toBe(500);
  state.refund = { ok: false };
  expect((await handleStoreEvent(stripe, event('charge.refunded', charge))).status).toBe(500);
});

test('refunds of charges outside the store are ignored', async () => {
  listed = [];
  expect((await handleStoreEvent(stripe, event('charge.refunded', { livemode: false, payment_intent: 'pi_x', amount_refunded: 1 }))).body).toMatchObject({ ignored: true });
  expect((await handleStoreEvent(stripe, event('charge.refunded', { livemode: true, payment_intent: 'pi_x', amount_refunded: 1 }))).body).toMatchObject({ ignored: true });
  expect(state.calls).toEqual([]);
});

test('reconcile accepts exactly the sum of lines plus shipping', () => {
  const s = paid(); s.amount_total = 11480;
  const ls = [line(LAMP, 2, 9980), line(VASE, 1, 0)];
  expect(reconcile(s, ls)).toEqual([{ product_id: LAMP, quantity: 2 }, { product_id: VASE, quantity: 1 }]);
  expect(reconcile({ ...s, amount_total: 11481 } as Stripe.Checkout.Session, ls)).toBeNull();
  expect(reconcile({ ...s, shipping_cost: null, amount_total: 9980 } as Stripe.Checkout.Session, ls)).toEqual([{ product_id: LAMP, quantity: 2 }, { product_id: VASE, quantity: 1 }]);
  expect(reconcile(s, [])).toBeNull();
});

test('a paid order e-mails the buyer once; a temporary e-mail failure asks Stripe to send the event again', async () => {
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).status).toBe(200);
  expect(state.emails).toEqual([['paid', 'cs_test_paid']]);
  // A repeated delivery (already fulfilled) still makes sure the e-mail went out.
  state.fulfill = { ok: true, value: 'duplicate' };
  await handleStoreEvent(stripe, event('checkout.session.completed'));
  expect(state.emails).toHaveLength(2);
  state.email = 'retry';
  expect(await handleStoreEvent(stripe, event('checkout.session.completed'))).toEqual({ status: 500, body: { received: false, reason: 'email' } });
  // Resend's daily quota used up: Stripe delivers the event again later, after the reset.
  state.email = 'limited';
  expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).status).toBe(500);
  // A refused message or no e-mail set up never blocks the order.
  for (const answer of ['failed', 'skipped']) {
    state.email = answer;
    expect((await handleStoreEvent(stripe, event('checkout.session.completed'))).status).toBe(200);
  }
  // An oversold order is not confirmed to the buyer.
  state.emails = []; state.email = 'sent'; state.fulfill = { ok: true, value: 'oversold' };
  await handleStoreEvent(stripe, event('checkout.session.completed'));
  expect(state.emails).toEqual([]);
});

test('a new refund e-mails the amount just refunded', async () => {
  session.metadata = { source: 'imaginne-lab-test', order_refunded_cents: '200' };
  await handleStoreEvent(stripe, event('charge.refunded', { id: 'ch_1', livemode: false, payment_intent: 'pi_1', amount_refunded: 500 }));
  expect(state.emails).toEqual([['refund', 'cs_test_paid', 300, 500]]);
  // Failure to e-mail does not undo or retry the recorded refund.
  state.emails = []; state.email = 'retry'; session.metadata = { source: 'imaginne-lab-test', order_refunded_cents: '500' };
  expect((await handleStoreEvent(stripe, event('charge.refunded', { id: 'ch_1', livemode: false, payment_intent: 'pi_1', amount_refunded: 900 }))).status).toBe(200);
});
