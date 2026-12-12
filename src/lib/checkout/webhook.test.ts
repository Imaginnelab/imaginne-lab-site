import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Stripe from 'stripe';

// The route: signature, size and environment. What happens to a verified event is
// fulfillment.ts, tested in fulfillment.test.ts.
const state = vi.hoisted(() => ({ handled: [] as string[], events: [] as unknown[][], answer: { status: 200, body: { received: true } } }));
vi.mock('@/lib/checkout/fulfillment', () => ({ handleStoreEvent: async (_stripe: unknown, event: { type: string }) => { state.handled.push(event.type); return state.answer; } }));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async (...args: unknown[]) => { state.events.push(args); } }));
import { POST } from '@/app/api/stripe/webhook/route';

const stripe = new Stripe('rk_test_isolated');
const secret = 'whsec_isolated';
beforeEach(() => {
  vi.stubEnv('STRIPE_CHECKOUT_ENABLED', 'true'); vi.stubEnv('STRIPE_SECRET_KEY', 'rk_test_isolated');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret); vi.stubEnv('CHECKOUT_SITE_URL', 'http://localhost:3000');
  vi.stubEnv('VERCEL', ''); vi.stubEnv('VERCEL_ENV', '');
  Object.assign(state, { handled: [], events: [], answer: { status: 200, body: { received: true } } });
});
afterEach(() => vi.unstubAllEnvs());
function eventRequest(type: string, live = false, key = secret) {
  const payload = JSON.stringify({ id: 'evt_isolated', object: 'event', type, livemode: live,
    data: { object: { id: 'cs_test_isolated', mode: 'payment', livemode: false, metadata: { source: 'imaginne-lab-test' }, status: 'complete', payment_status: 'paid' } } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: key });
  return new Request('http://localhost:3000/api/stripe/webhook/', { method: 'POST', body: payload, headers: { 'stripe-signature': signature } });
}

test('rejects missing, forged and wrongly-keyed signatures before anything is handled', async () => {
  expect((await POST(new Request('http://localhost/api/stripe/webhook/', { method: 'POST', body: '{}' }))).status).toBe(400);
  expect((await POST(new Request('http://localhost/api/stripe/webhook/', { method: 'POST', body: '{}', headers: { 'stripe-signature': 'forged' } }))).status).toBe(400);
  expect((await POST(eventRequest('checkout.session.completed', false, 'whsec_someone_else'))).status).toBe(400);
  expect(state.handled).toEqual([]);
});

test('a signed live event is refused and reported to administrators', async () => {
  expect((await POST(eventRequest('checkout.session.completed', true))).status).toBe(400);
  expect(state.handled).toEqual([]);
  expect(state.events).toEqual([['webhook_rejected', { type: 'checkout.session.completed', reason: 'livemode' }]]);
});

test('a verified test event is handed to fulfillment and its answer returned (500 makes Stripe retry)', async () => {
  expect((await POST(eventRequest('checkout.session.completed'))).status).toBe(200);
  state.answer = { status: 500, body: { received: false } } as typeof state.answer;
  expect((await POST(eventRequest('charge.refunded'))).status).toBe(500);
  expect(state.handled).toEqual(['checkout.session.completed', 'charge.refunded']);
});

test('oversized bodies are rejected before parsing, and a missing secret disables the endpoint', async () => {
  expect((await POST(new Request('http://localhost/api/stripe/webhook/', { method: 'POST', body: 'x'.repeat(256_001), headers: { 'stripe-signature': 'forged' } }))).status).toBe(413);
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
  expect((await POST(eventRequest('checkout.session.completed'))).status).toBe(503);
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret); vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_x');
  expect((await POST(eventRequest('checkout.session.completed'))).status).toBe(503);
  expect(state.handled).toEqual([]);
});
