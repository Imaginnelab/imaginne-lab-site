import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ closed: false,
  user: { id: 'user', email: 'user@isolated.test' } as { id: string; email: string } | null,
  configured: true, taxEnabled: false, price: 4990, creates: vi.fn(), reads: vi.fn(),
  settings: vi.fn(), registrations: vi.fn(),
  quote: vi.fn(),
  customers: vi.fn(),
  allowed: true, slots: vi.fn(),
  hold: { ok: true, value: true } as { ok: boolean; value?: boolean }, holds: vi.fn(), expires: vi.fn(),
  coupons: vi.fn(), retrieves: vi.fn(), reserve: vi.fn(), quoteCoupon: vi.fn(), attachStripe: vi.fn(), attachSession: vi.fn(),
  releaseRequest: vi.fn(), releaseSession: vi.fn(), releaseReservation: vi.fn(),
}));
const EXPIRY = new Date('2026-12-13T12:35:00Z');
vi.mock('./inventory', async (original) => ({
  ...(await original<typeof import('./inventory')>()),
  checkoutExpiry: () => EXPIRY,
  reserveStock: async (...args: unknown[]) => { state.holds(...args); return state.hold; },
  releaseReservation: (...args: unknown[]) => state.releaseReservation(...args),
}));
vi.mock('./coupons', async (original) => ({
  ...(await original<typeof import('./coupons')>()),
  reserveCoupon: (...args: unknown[]) => state.reserve(...args),
  quoteCoupon: (...args: unknown[]) => state.quoteCoupon(...args),
  attachCouponStripe: (...args: unknown[]) => state.attachStripe(...args),
  attachCouponSession: (...args: unknown[]) => state.attachSession(...args),
  releaseCouponRequest: (...args: unknown[]) => state.releaseRequest(...args),
  releaseCouponSession: (...args: unknown[]) => state.releaseSession(...args),
}));
vi.mock('@/lib/rate-limit', () => ({ takeActionSlot: async (action: string) => { state.slots(action); return state.allowed; } }));
vi.mock('@/lib/dal', () => ({ getCurrentUser: async () => state.user, siteOpen: async () => !state.closed }));
vi.mock('@/lib/shipping/service', () => ({ quoteCartShipping: (...args: unknown[]) => state.quote(...args) }));
vi.mock('@/lib/products/queries', () => ({ getCartProducts: (...args: unknown[]) => {
  state.reads(...args);
  return { ok: true, products: [{ id: '10000000-0000-4000-8000-000000000001', name: 'Vaso', priceCents: state.price, colors: [], stockQuantity: 5, photos: ['/vase.jpg'] }] };
} }));
vi.mock('./stripe', () => ({
  CHECKOUT_SOURCE: 'imaginne-lab-test', INTEGRATION_IDENTIFIER: 'imaginne_checkout_ktxqnrva',
  checkoutSettings: () => state.configured ? { origin: 'http://localhost:3000', shippingCents: 0, taxEnabled: state.taxEnabled } : null,
  validCheckoutUrl: (url: string) => url === 'https://checkout.stripe.com/test',
  stripeClient: () => ({ customers: { create: state.customers }, coupons: { create: state.coupons },
    checkout: { sessions: { create: state.creates, expire: state.expires, retrieve: state.retrieves } }, tax: { settings: { retrieve: state.settings }, registrations: { list: state.registrations } } }),
}));
import { createCheckout, previewCoupon } from './actions';
const input = { locale: 'pt', lines: [{ id: '10000000-0000-4000-8000-000000000001', quantity: 2 }], subtotalCents: 9980, requestId: '40000000-0000-4000-8000-000000000001' };

beforeEach(() => {
  vi.stubEnv('CANADA_POST_ENABLED', 'false');
  Object.assign(state, { closed: false, user: { id: 'user', email: 'user@isolated.test' }, configured: true, taxEnabled: false, price: 4990, allowed: true, hold: { ok: true, value: true } });
  vi.clearAllMocks();
  state.creates.mockResolvedValue({ id: 'cs_test_checkout', livemode: false, url: 'https://checkout.stripe.com/test' });
  state.customers.mockResolvedValue({ id: 'cus_isolated', livemode: false });
  state.settings.mockResolvedValue({ status: 'active' });
  state.registrations.mockResolvedValue({ data: [{ country: 'CA', status: 'active' }] });
  state.expires.mockResolvedValue({ status: 'expired' });
  state.reserve.mockResolvedValue({ status: 'ok', redemption_id: REDEMPTION, code: 'WELCOME10', discount_cents: 998 });
  state.coupons.mockImplementation(async (params: { id: string; amount_off: number }) => ({ id: params.id, livemode: false, amount_off: params.amount_off, currency: 'cad' }));
  state.attachStripe.mockResolvedValue(true);
  state.attachSession.mockResolvedValue(true);
  state.releaseRequest.mockResolvedValue({ ok: true, value: null });
  state.releaseSession.mockResolvedValue({ ok: true, value: null });
  state.releaseReservation.mockResolvedValue({ ok: true, value: null });
});
const REDEMPTION = '60000000-0000-4000-8000-000000000001';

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

// Coupons -------------------------------------------------------------------------------------
const withCoupon = { ...input, coupon: { code: 'welcome10', discountCents: 998 } };

test('a coupon is held by the database for the server subtotal and charged through one single-use Stripe coupon', async () => {
  expect(await createCheckout(withCoupon)).toEqual({ ok: true, url: 'https://checkout.stripe.com/test', sessionId: 'cs_test_checkout' });
  // The code is normalised; the subtotal is the server's, never the browser's discount.
  expect(state.reserve).toHaveBeenCalledWith('WELCOME10', input.requestId, 9980, EXPIRY);
  const [coupon, options] = state.coupons.mock.calls[0];
  expect(coupon).toMatchObject({ id: 'il-' + REDEMPTION, amount_off: 998, currency: 'cad', duration: 'once', max_redemptions: 1, name: 'WELCOME10' });
  expect(coupon).not.toHaveProperty('percent_off');
  expect(options).toEqual({ idempotencyKey: 'checkout-coupon-' + REDEMPTION });
  const params = state.creates.mock.calls[0][0];
  expect(params.discounts).toEqual([{ coupon: 'il-' + REDEMPTION }]);
  expect(params).not.toHaveProperty('allow_promotion_codes');
  expect(params.metadata).toMatchObject({ coupon_code: 'WELCOME10', coupon_discount_cents: '998' });
  expect(state.attachSession).toHaveBeenCalledWith(REDEMPTION, 'cs_test_checkout');
  expect(state.releaseRequest).not.toHaveBeenCalled();
});

test('without a coupon nothing is held and no discount reaches Stripe', async () => {
  await createCheckout(input);
  expect(state.reserve).not.toHaveBeenCalled(); expect(state.coupons).not.toHaveBeenCalled();
  expect(state.creates.mock.calls[0][0]).not.toHaveProperty('discounts');
});

test('refused, used, throttled or changed coupons never open a payment', async () => {
  for (const [status, error] of [['invalid', 'couponInvalid'], ['used', 'couponUsed'], ['throttled', 'couponThrottled']] as const) {
    state.reserve.mockResolvedValueOnce({ status });
    expect(await createCheckout(withCoupon)).toEqual({ ok: false, error });
  }
  state.reserve.mockResolvedValueOnce(null);
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'unavailable' });
  // The page showed another discount than the database computes now: the hold is given back.
  state.reserve.mockResolvedValueOnce({ status: 'ok', redemption_id: REDEMPTION, code: 'WELCOME10', discount_cents: 500 });
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'couponChanged' });
  expect(state.releaseRequest).toHaveBeenCalledWith(REDEMPTION);
  expect(state.creates).not.toHaveBeenCalled(); expect(state.coupons).not.toHaveBeenCalled();
});

test('forged coupon input is refused before any lookup: one code, a valid shape, a positive discount', async () => {
  for (const coupon of [{ code: "' OR 1=1 --", discountCents: 998 }, { code: 'AB', discountCents: 998 }, { code: 'WELCOME10', discountCents: 0 },
    { code: 'WELCOME10', discountCents: -500 }, { code: 'WELCOME10', discountCents: 998, extra: 'STACK' }, [{ code: 'A10', discountCents: 1 }, { code: 'B10', discountCents: 1 }],
    { code: 'X'.repeat(33), discountCents: 1 }, { code: 'WELCOME10\u0000', discountCents: 998 }]) {
    expect(await createCheckout({ ...input, coupon }), JSON.stringify(coupon)).toEqual({ ok: false, error: 'invalid' });
  }
  expect(await createCheckout({ ...withCoupon, coupons: [withCoupon.coupon] })).toEqual({ ok: false, error: 'invalid' });
  expect(state.reserve).not.toHaveBeenCalled();
});

test('an open checkout of the same account with the same coupon is closed before the coupon moves to the new one', async () => {
  state.reserve.mockResolvedValueOnce({ status: 'busy', session_id: 'cs_test_previous' });
  state.retrieves.mockResolvedValueOnce({ id: 'cs_test_previous', status: 'open', client_reference_id: 'user' });
  expect((await createCheckout(withCoupon)).ok).toBe(true);
  expect(state.expires).toHaveBeenCalledWith('cs_test_previous');
  expect(state.releaseReservation).toHaveBeenCalledWith('cs_test_previous');
  expect(state.reserve).toHaveBeenCalledTimes(2);
  // One that is already paid (or being paid) keeps the coupon: no second use.
  vi.clearAllMocks();
  state.reserve.mockResolvedValueOnce({ status: 'busy', session_id: 'cs_test_previous' });
  state.retrieves.mockResolvedValueOnce({ id: 'cs_test_previous', status: 'complete', client_reference_id: 'user' });
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'couponUsed' });
  expect(state.expires).not.toHaveBeenCalled(); expect(state.creates).not.toHaveBeenCalled();
  // A session of somebody else is never touched.
  state.reserve.mockResolvedValueOnce({ status: 'busy', session_id: 'cs_test_previous' });
  state.retrieves.mockResolvedValueOnce({ id: 'cs_test_previous', status: 'open', client_reference_id: 'another-user' });
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.expires).not.toHaveBeenCalled();
});

test('a failure after the hold gives the coupon back; a lost hold closes the new session', async () => {
  state.creates.mockRejectedValueOnce(new Error('network'));
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.releaseRequest).toHaveBeenCalledWith(REDEMPTION);
  state.coupons.mockRejectedValueOnce(Object.assign(new Error('private'), { statusCode: 403, code: 'more_permissions_required' }));
  state.releaseRequest.mockClear();
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.releaseRequest).toHaveBeenCalledWith(REDEMPTION);
  state.attachSession.mockResolvedValueOnce(false);
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'couponChanged' });
  expect(state.expires).toHaveBeenCalledWith('cs_test_checkout');
  state.hold = { ok: true, value: false };
  expect(await createCheckout(withCoupon)).toEqual({ ok: false, error: 'stock' });
  expect(state.releaseSession).toHaveBeenCalledWith('cs_test_checkout');
});

test('a retried attempt reuses the Stripe coupon already made for its hold', async () => {
  state.reserve.mockResolvedValueOnce({ status: 'ok', redemption_id: REDEMPTION, code: 'WELCOME10', discount_cents: 998, stripe_coupon_id: 'il-' + REDEMPTION });
  expect((await createCheckout(withCoupon)).ok).toBe(true);
  expect(state.coupons).not.toHaveBeenCalled();
  expect(state.creates.mock.calls[0][0].discounts).toEqual([{ coupon: 'il-' + REDEMPTION }]);
});

test('the coupon preview needs a signed-in buyer and the current subtotal, and never touches Stripe', async () => {
  const preview = { locale: 'pt', lines: input.lines, subtotalCents: 9980, code: 'welcome10' };
  state.quoteCoupon.mockResolvedValue({ status: 'ok', code: 'WELCOME10', discount_cents: 998 });
  expect(await previewCoupon(preview)).toEqual({ ok: true, code: 'WELCOME10', discountCents: 998 });
  expect(state.quoteCoupon).toHaveBeenCalledWith('WELCOME10', 9980);
  for (const status of ['invalid', 'used', 'throttled'] as const) {
    state.quoteCoupon.mockResolvedValueOnce({ status });
    expect(await previewCoupon(preview)).toEqual({ ok: false, error: status });
  }
  expect(await previewCoupon({ ...preview, subtotalCents: 1 })).toEqual({ ok: false, error: 'priceChanged' });
  expect(await previewCoupon({ ...preview, code: 'a b' })).toEqual({ ok: false, error: 'invalid' });
  state.user = null;
  expect(await previewCoupon(preview)).toEqual({ ok: false, error: 'signIn' });
  expect(state.quoteCoupon).toHaveBeenCalledTimes(4);
  expect(state.creates).not.toHaveBeenCalled(); expect(state.coupons).not.toHaveBeenCalled();
});

test('under maintenance no checkout opens and no coupon is looked up, whatever an old tab sends', async () => {
  state.closed = true;
  expect(await createCheckout(input)).toEqual({ ok: false, error: 'unavailable' });
  expect(await previewCoupon({ locale: 'pt', lines: input.lines, subtotalCents: 9980, code: 'WELCOME10' })).toEqual({ ok: false, error: 'unavailable' });
  expect(state.creates).not.toHaveBeenCalled();
  expect(state.reserve).not.toHaveBeenCalled();
});
