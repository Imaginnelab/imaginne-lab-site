import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: { id: 'user', email: 'user@isolated.test' } as { id: string; email: string } | null,
  configured: true, taxEnabled: false, price: 4990, creates: vi.fn(), reads: vi.fn(),
  settings: vi.fn(), registrations: vi.fn(),
  quote: vi.fn(),
  customers: vi.fn(),
  allowed: true, slots: vi.fn(),
  hold: { ok: true, value: true } as { ok: boolean; value?: boolean }, holds: vi.fn(), expires: vi.fn(),
}));
const EXPIRY = new Date('2026-12-13T12:35:00Z');
vi.mock('./inventory', async (original) => ({
  ...(await original<typeof import('./inventory')>()),
  checkoutExpiry: () => EXPIRY,
  reserveStock: async (...args: unknown[]) => { state.holds(...args); return state.hold; },
}));
vi.mock('@/lib/rate-limit', () => ({ takeActionSlot: async (action: string) => { state.slots(action); return state.allowed; } }));
vi.mock('@/lib/dal', () => ({ getCurrentUser: async () => state.user }));
vi.mock('@/lib/shipping/service', () => ({ quoteCartShipping: (...args: unknown[]) => state.quote(...args) }));
vi.mock('@/lib/products/queries', () => ({ getCartProducts: (...args: unknown[]) => {
  state.reads(...args);
  return { ok: true, products: [{ id: '10000000-0000-4000-8000-000000000001', name: 'Vaso', priceCents: state.price, colors: [], stockQuantity: 5, photos: ['/vase.jpg'] }] };
} }));
vi.mock('./stripe', () => ({
  CHECKOUT_SOURCE: 'imaginne-lab-test', INTEGRATION_IDENTIFIER: 'imaginne_checkout_ktxqnrva',
  checkoutSettings: () => state.configured ? { origin: 'http://localhost:3000', shippingCents: 0, taxEnabled: state.taxEnabled } : null,
  validCheckoutUrl: (url: string) => url === 'https://checkout.stripe.com/test',
  stripeClient: () => ({ customers: { create: state.customers }, checkout: { sessions: { create: state.creates, expire: state.expires } }, tax: { settings: { retrieve: state.settings }, registrations: { list: state.registrations } } }),
}));
import { createCheckout } from './actions';
const input = { locale: 'pt', lines: [{ id: '10000000-0000-4000-8000-000000000001', quantity: 2 }], subtotalCents: 9980, requestId: '40000000-0000-4000-8000-000000000001' };

beforeEach(() => {
  vi.stubEnv('CANADA_POST_ENABLED', 'false');
  Object.assign(state, { user: { id: 'user', email: 'user@isolated.test' }, configured: true, taxEnabled: false, price: 4990, allowed: true, hold: { ok: true, value: true } });
  vi.clearAllMocks();
  state.creates.mockResolvedValue({ id: 'cs_test_checkout', livemode: false, url: 'https://checkout.stripe.com/test' });
  state.customers.mockResolvedValue({ id: 'cus_isolated', livemode: false });
  state.settings.mockResolvedValue({ status: 'active' });
  state.registrations.mockResolvedValue({ data: [{ country: 'CA', status: 'active' }] });
  state.expires.mockResolvedValue({ status: 'expired' });
});

const shipping = { address: { name: 'Test Recipient', line1: '123 Test Street', line2: '', city: 'Vancouver', province: 'BC', postalCode: 'V6B 1A1' }, serviceCode: 'DOM.EP', amountCents: 1295 };

test('recalculates shipping server-side and binds the charged rate to a fixed validated destination', async () => {
  vi.stubEnv('CANADA_POST_ENABLED', 'true');
  state.quote.mockResolvedValue({ ok: true, rates: [{ serviceCode: 'DOM.EP', name: 'Expedited Parcel', amountCents: 1295 }] });
  expect((await createCheckout({ ...input, shipping })).ok).toBe(true);
  const params = state.creates.mock.calls[0][0];
  expect(state.quote.mock.calls[0][2]).toBe('V6B1A1');
  expect(params.shipping_options[0].shipping_rate_data).toMatchObject({ display_name: 'Canada Post · Expedited Parcel', fixed_amount: { amount: 1295, currency: 'cad' } });
  expect(params.payment_intent_data.shipping.address).toMatchObject({ country: 'CA', postal_code: 'V6B1A1', state: 'BC' });
  expect(params).not.toHaveProperty('shipping_address_collection');
  expect(params.metadata).toMatchObject({ shipping_carrier: 'canada-post', shipping_service: 'DOM.EP', shipping_postal_code: 'V6B1A1' });
  expect(state.customers.mock.calls[0][0]).toMatchObject({ email: 'user@isolated.test', name: 'Test Recipient',
    address: { line1: '123 Test Street', line2: '', city: 'Vancouver', state: 'BC', postal_code: 'V6B1A1', country: 'CA' },
    metadata: { user_id: 'user' } });
  expect(params).toMatchObject({ customer: 'cus_isolated', billing_address_collection: 'required', customer_update: { address: 'auto' } });
  expect(params).not.toHaveProperty('customer_email');
});

test('billing snapshots reuse retry keys and are isolated by buyer, attempt and full destination', async () => {
  vi.stubEnv('CANADA_POST_ENABLED', 'true');
  state.quote.mockResolvedValue({ ok: true, rates: [{ serviceCode: 'DOM.EP', name: 'Expedited Parcel', amountCents: 1295 }] });
  const purchase = { ...input, shipping };
  await createCheckout(purchase); await createCheckout(purchase);
  const original = state.customers.mock.calls[0][1];
  expect(state.customers.mock.calls[1][1]).toEqual(original);
  await createCheckout({ ...purchase, shipping: { ...shipping, address: { ...shipping.address, line2: 'Unit 4' } } });
  expect(state.customers.mock.calls[2][1]).not.toEqual(original);
  state.user = { id: 'other-owner', email: 'user@isolated.test' };
  await createCheckout(purchase);
  expect(state.customers.mock.calls[3][1]).not.toEqual(original);
  expect(state.customers.mock.calls[3][0].metadata.user_id).toBe('other-owner');
});

test('billing provider errors or live customer responses never create a payment or expose private errors', async () => {
  vi.stubEnv('CANADA_POST_ENABLED', 'true');
  state.quote.mockResolvedValue({ ok: true, rates: [{ serviceCode: 'DOM.EP', name: 'Expedited Parcel', amountCents: 1295 }] });
  state.customers.mockRejectedValueOnce(new Error('isolated private provider error'));
  expect(await createCheckout({ ...input, shipping })).toEqual({ ok: false, error: 'unavailable' });
  state.customers.mockResolvedValueOnce({ id: 'cus_unexpected', livemode: true });
  expect(await createCheckout({ ...input, shipping })).toEqual({ ok: false, error: 'unavailable' });
  expect(state.creates).not.toHaveBeenCalled();
});

test('a restricted key without Customers permission still opens checkout with the validated shipping destination and price', async () => {
  vi.stubEnv('CANADA_POST_ENABLED', 'true');
  state.quote.mockResolvedValue({ ok: true, rates: [{ serviceCode: 'DOM.EP', name: 'Expedited Parcel', amountCents: 1295 }] });
  state.customers.mockRejectedValueOnce(Object.assign(new Error('private Stripe permission detail'), { statusCode: 403, code: 'more_permissions_required' }));
  expect(await createCheckout({ ...input, shipping })).toEqual({ ok: true, url: 'https://checkout.stripe.com/test', sessionId: 'cs_test_checkout' });
  const params = state.creates.mock.calls[0][0];
  expect(params).not.toHaveProperty('customer');
  expect(params).not.toHaveProperty('customer_update');
  expect(params).toMatchObject({ customer_email: 'user@isolated.test', billing_address_collection: 'required',
    payment_intent_data: { shipping: { address: { postal_code: 'V6B1A1', country: 'CA' } } },
    metadata: { shipping_carrier: 'canada-post', shipping_service: 'DOM.EP', shipping_postal_code: 'V6B1A1' } });
  expect(params.shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(1295);
  expect(params).not.toHaveProperty('shipping_address_collection');
});

test('permission failures from Checkout itself are not mistaken for optional billing prefill', async () => {
  vi.stubEnv('CANADA_POST_ENABLED', 'true');
  state.quote.mockResolvedValue({ ok: true, rates: [{ serviceCode: 'DOM.EP', name: 'Expedited Parcel', amountCents: 1295 }] });
  state.creates.mockRejectedValueOnce(Object.assign(new Error('private Stripe permission detail'), { statusCode: 403, code: 'more_permissions_required' }));
  expect(await createCheckout({ ...input, shipping })).toEqual({ ok: false, error: 'unavailable' });
});

test('refuses missing, forged, unavailable or changed shipping before creating a payment', async () => {
  vi.stubEnv('CANADA_POST_ENABLED', 'true');
  expect(await createCheckout(input)).toMatchObject({ error: 'shippingRequired' });
  expect(await createCheckout({ ...input, shipping: { ...shipping, address: { ...shipping.address, province: 'ON' } } })).toMatchObject({ error: 'invalid' });
  state.quote.mockResolvedValue({ ok: true, rates: [{ serviceCode: 'DOM.EP', amountCents: 1395 }] });
  expect(await createCheckout({ ...input, shipping })).toMatchObject({ error: 'shippingChanged' });
  state.quote.mockResolvedValue({ ok: true, rates: [{ serviceCode: 'DOM.XP', amountCents: 1295 }] });
  expect(await createCheckout({ ...input, shipping })).toMatchObject({ error: 'shippingChanged' });
  state.quote.mockResolvedValue({ ok: false, error: 'providerUnavailable' });
  expect(await createCheckout({ ...input, shipping })).toMatchObject({ error: 'shippingUnavailable' });
  expect(state.creates).not.toHaveBeenCalled();
  expect(state.customers).not.toHaveBeenCalled();
});

test('rejects malformed input and unauthenticated calls before product or Stripe access', async () => {
  expect(await createCheckout({ ...input, price: 1 })).toMatchObject({ error: 'invalid' });
  state.user = null;
  expect(await createCheckout(input)).toMatchObject({ error: 'signIn' });
  expect(state.reads).not.toHaveBeenCalled(); expect(state.creates).not.toHaveBeenCalled();
});

test('validates current price and refuses to silently charge a changed amount', async () => {
  state.price = 5100;
  expect(await createCheckout(input)).toMatchObject({ error: 'priceChanged' });
  expect(state.creates).not.toHaveBeenCalled();
});

test('uses verified identity, server prices, CAD, dynamic payment methods and stable retry keys', async () => {
  expect(await createCheckout(input)).toEqual({ ok: true, url: 'https://checkout.stripe.com/test', sessionId: 'cs_test_checkout' });
  await createCheckout(input);
  const [params, options] = state.creates.mock.calls[0];
  expect(params.client_reference_id).toBe('user');
  expect(params.line_items[0].price_data).toMatchObject({ unit_amount: 4990, currency: 'cad' });
  expect(params).not.toHaveProperty('payment_method_types');
  expect(params.success_url).toContain('/pt/checkout/result/?session_id={CHECKOUT_SESSION_ID}');
  expect(state.creates.mock.calls[1][1]).toEqual(options);
  await createCheckout({ ...input, requestId: '40000000-0000-4000-8000-000000000002' });
  expect(state.creates.mock.calls[2][1]).not.toEqual(options);
});

test('never collects tax or calls Tax APIs, even with stale tax settings', async () => {
  state.taxEnabled = true;
  expect((await createCheckout(input)).ok).toBe(true);
  const params = state.creates.mock.calls[0][0];
  expect(params.automatic_tax).toEqual({ enabled: false });
  expect(params.line_items.every((line: object) => !('tax_rates' in line))).toBe(true);
  expect(state.settings).not.toHaveBeenCalled();
  expect(state.registrations).not.toHaveBeenCalled();
});

test('configuration, Stripe errors, live responses and untrusted URLs never expose provider details', async () => {
  state.configured = false; expect(await createCheckout(input)).toMatchObject({ error: 'configuration' });
  state.configured = true;
  state.creates.mockRejectedValueOnce(new Error('secret provider error'));
  expect(await createCheckout(input)).toEqual({ ok: false, error: 'unavailable' });
  for (const session of [{ livemode: true, url: 'https://checkout.stripe.com/test' }, { livemode: false, url: 'https://attacker.test' }]) {
    state.creates.mockResolvedValueOnce(session); expect(await createCheckout(input)).toMatchObject({ error: 'unavailable' });
  }
});

test('the browser cannot add coupons, discounts, amounts, currencies or another buyer to the payment', async () => {
  const forged = [
    { ...input, coupon: 'FREE100' }, { ...input, discounts: [{ coupon: 'x' }] }, { ...input, allow_promotion_codes: true },
    { ...input, currency: 'usd' }, { ...input, userId: 'someone-else' }, { ...input, amountCents: 1 },
    { ...input, lines: [{ ...input.lines[0], priceCents: 1 }] }, { ...input, lines: [{ ...input.lines[0], quantity: -1 }] },
    { ...input, lines: [{ ...input.lines[0], quantity: 1.5 }] }, { ...input, lines: [{ ...input.lines[0], quantity: 100 }] },
    { ...input, subtotalCents: 0 }, { ...input, requestId: 'not-a-uuid' }, { ...input, lines: [] },
  ];
  for (const attempt of forged) expect(await createCheckout(attempt), JSON.stringify(attempt).slice(0, 80)).toMatchObject({ ok: false, error: 'invalid' });
  expect(state.reads).not.toHaveBeenCalled();
  expect(state.creates).not.toHaveBeenCalled();
  // A genuine checkout never opens promotion codes or discounts, and always charges the catalogue price in CAD.
  expect((await createCheckout(input)).ok).toBe(true);
  const params = state.creates.mock.calls[0][0];
  expect(params).not.toHaveProperty('allow_promotion_codes');
  expect(params).not.toHaveProperty('discounts');
  expect(params.client_reference_id).toBe('user');
  expect(params.line_items).toEqual([expect.objectContaining({ quantity: 2, price_data: expect.objectContaining({ currency: 'cad', unit_amount: 4990 }) })]);
});

test('an account over its checkout limit creates nothing at Stripe', async () => {
  state.allowed = false;
  expect(await createCheckout(input)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.slots).toHaveBeenCalledWith('checkout');
  expect(state.reads).not.toHaveBeenCalled();
  expect(state.customers).not.toHaveBeenCalled();
  expect(state.creates).not.toHaveBeenCalled();
});

test('the checkout holds its stock until the Stripe session expires', async () => {
  const result = await createCheckout(input);
  expect(result).toEqual({ ok: true, url: 'https://checkout.stripe.com/test', sessionId: 'cs_test_checkout' });
  expect(state.creates.mock.calls[0][0].expires_at).toBe(EXPIRY.getTime() / 1000);
  // Held with the session's own expiry.
  expect(state.holds).toHaveBeenCalledWith('cs_test_checkout', [{ product_id: input.lines[0].id, quantity: 2 }], EXPIRY);
  expect(state.expires).not.toHaveBeenCalled();
});

test('without stock to hold, the new session is closed at once and can never be paid', async () => {
  state.hold = { ok: true, value: false };
  expect(await createCheckout(input)).toEqual({ ok: false, error: 'stock' });
  expect(state.expires).toHaveBeenCalledWith('cs_test_checkout');
  state.hold = { ok: false };
  expect(await createCheckout(input)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.expires).toHaveBeenCalledTimes(2);
});

test('a failure to close the session still refuses the checkout', async () => {
  state.hold = { ok: true, value: false };
  state.expires.mockRejectedValueOnce(new Error('network'));
  expect(await createCheckout(input)).toEqual({ ok: false, error: 'stock' });
});
