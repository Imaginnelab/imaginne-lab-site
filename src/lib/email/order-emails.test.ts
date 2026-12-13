import { beforeEach, expect, test, vi } from 'vitest';
import type Stripe from 'stripe';

const state = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], result: 'sent' as string, detail: true, events: [] as unknown[][] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async (...args: unknown[]) => { state.events.push(args); } }));
vi.mock('@/lib/checkout/stripe', () => ({ checkoutSettings: () => ({ origin: 'https://www.imaginnelab.com' }) }));
vi.mock('@/lib/orders/receipt', () => ({ createReceiptPdf: async () => Buffer.from('%PDF-1.7') }));
vi.mock('@/lib/orders/queries', () => ({
  orderDetail: async (_stripe: unknown, session: Stripe.Checkout.Session) => state.detail ? { ok: true, order: {
    id: session.id, number: session.id.slice(-10).toUpperCase(), createdAt: '2026-12-13T15:00:00.000Z', status: 'confirmed', amountCents: 1000, preview: '', quantity: 1,
    image: null, estimatedDelivery: null, paymentConfirmed: true, customerName: 'Ana', paymentMethod: 'card', items: [{ name: 'Vaso', quantity: 1, amountCents: 1000, image: null, productId: null }],
    subtotalCents: 1000, shippingCents: 0, taxCents: 0, refundedCents: 0, recipient: null, trackingNumber: '', trackingUrl: null, revision: 0, timeline: {},
  } } : { ok: false, error: 'unavailable' },
}));
vi.mock('./send', async (original) => ({ ...(await original<typeof import('./send')>()), sendEmail: async (message: Record<string, unknown>) => { state.sent.push(message); return state.result; } }));
import { sendOrderPaidEmail, sendOrderRefundEmail, sendOrderStatusEmail, sessionLocale } from './order-emails';

const session = (extra: Partial<Stripe.Checkout.Session> = {}) => ({ id: 'cs_test_abcdefghij0123456789', locale: 'pt-BR', customer_details: { email: 'ana@example.com' },
  metadata: { source: 'imaginne-lab-test' }, ...extra }) as unknown as Stripe.Checkout.Session;
const update = vi.fn(async () => ({}));
const retrieve = vi.fn(async () => session());
const stripe = { checkout: { sessions: { update, retrieve } } } as unknown as Pick<Stripe, 'checkout'>;

beforeEach(() => { vi.clearAllMocks(); vi.stubEnv('RESEND_API_KEY', 're_isolated_key_123'); Object.assign(state, { sent: [], result: 'sent', detail: true, events: [] }); });

test('the purchase e-mail goes to the buyer in the purchase language, with the receipt, and is marked on the order', async () => {
  expect(await sendOrderPaidEmail(stripe, session())).toBe('sent');
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0]).toMatchObject({ to: 'ana@example.com', subject: 'Recebemos seu pedido #0123456789', idempotencyKey: 'order-paid-cs_test_abcdefghij0123456789' });
  expect(state.sent[0].attachments).toEqual([{ filename: 'receipt-IMG-0123456789.pdf', content: Buffer.from('%PDF-1.7') }]);
  expect(update).toHaveBeenCalledWith('cs_test_abcdefghij0123456789', { metadata: { order_email_paid: '1' } }, { idempotencyKey: 'order-email-paid-cs_test_abcdefghij0123456789' });
});

test('an order already e-mailed, a failed send or no e-mail set up leaves the mark alone', async () => {
  expect(await sendOrderPaidEmail(stripe, session({ metadata: { order_email_paid: '1' } }))).toBe('sent');
  expect(state.sent).toEqual([]);
  state.result = 'retry';
  expect(await sendOrderPaidEmail(stripe, session())).toBe('retry');
  vi.stubEnv('RESEND_API_KEY', '');
  expect(await sendOrderPaidEmail(stripe, session())).toBe('skipped');
  expect(update).not.toHaveBeenCalled();
});

test('no valid buyer address is a final failure, an unreadable order a retry', async () => {
  expect(await sendOrderPaidEmail(stripe, session({ customer_details: null, customer_email: null }))).toBe('failed');
  state.detail = false;
  expect(await sendOrderPaidEmail(stripe, session())).toBe('retry');
});

test('stage and refund e-mails use one key per stage and per refunded total', async () => {
  await sendOrderStatusEmail(stripe, 'cs_test_abcdefghij0123456789', 'shipped');
  await sendOrderRefundEmail(stripe, session(), 300, 500);
  expect(state.sent.map((mail) => mail.idempotencyKey)).toEqual(['order-status-cs_test_abcdefghij0123456789-shipped', 'order-refund-cs_test_abcdefghij0123456789-500']);
  expect(await sendOrderStatusEmail(stripe, 'cs_test_abcdefghij0123456789', 'confirmed')).toBe('skipped');
  expect(await sendOrderRefundEmail(stripe, session(), 0, 500)).toBe('skipped');
});

test('the language follows the Stripe Checkout locale', () => {
  expect(sessionLocale({ locale: 'pt-BR' })).toBe('pt');
  expect(sessionLocale({ locale: 'fr-CA' })).toBe('fr');
  expect(sessionLocale({ locale: 'en' })).toBe('en');
  expect(sessionLocale({ locale: null })).toBe('en');
});

test('every e-mail that does not go out is recorded for the dashboard, with why, and never the address', async () => {
  state.result = 'limited';
  await sendOrderPaidEmail(stripe, session());
  state.result = 'retry';
  await sendOrderStatusEmail(stripe, 'cs_test_abcdefghij0123456789', 'shipped');
  state.result = 'failed';
  await sendOrderRefundEmail(stripe, session(), 300, 500);
  await sendOrderPaidEmail(stripe, session({ customer_details: null, customer_email: null }));
  vi.stubEnv('RESEND_API_KEY', '');
  await sendOrderStatusEmail(stripe, 'cs_test_abcdefghij0123456789', 'delivered');
  retrieve.mockRejectedValueOnce(new Error('offline'));
  vi.stubEnv('RESEND_API_KEY', 're_isolated_key_123');
  await sendOrderStatusEmail(stripe, 'cs_test_abcdefghij0123456789', 'packing');
  const order = 'cs_test_abcdefghij0123456789';
  expect(state.events).toEqual([
    ['email_unsent', { email: 'order_paid', reason: 'limit', order }],
    ['email_unsent', { email: 'order_shipped', reason: 'error', order }],
    ['email_unsent', { email: 'order_refund', reason: 'rejected', order }],
    ['email_unsent', { email: 'order_paid', reason: 'no_address', order }],
    ['email_unsent', { email: 'order_delivered', reason: 'not_configured', order }],
    ['email_unsent', { email: 'order_packing', reason: 'error', order }],
  ]);
  expect(JSON.stringify(state.events)).not.toContain('example.com');
  // A sent e-mail records nothing.
  state.events = []; state.result = 'sent';
  await sendOrderStatusEmail(stripe, order, 'shipped');
  expect(state.events).toEqual([]);
});
