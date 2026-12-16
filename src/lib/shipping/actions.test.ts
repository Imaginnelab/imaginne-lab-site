import { beforeEach, expect, test, vi } from 'vitest';
const state = vi.hoisted(() => ({ closed: false, user: true, configured: true, allowed: true, products: vi.fn(), rates: vi.fn(), slots: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ takeActionSlot: async (action: string) => { state.slots(action); return state.allowed; } }));
vi.mock('@/lib/dal', () => ({ getCurrentUser: async () => state.user ? { id: 'isolated-user' } : null, siteOpen: async () => !state.closed }));
vi.mock('@/lib/products/queries', () => ({ getCartProducts: (...args: unknown[]) => state.products(...args) }));
vi.mock('./config', () => ({ canadaPostSettings: () => state.configured ? { paddingCm: 2, packagingGrams: 100 } : null }));
vi.mock('./canada-post', () => ({ getCanadaPostRates: (...args: unknown[]) => state.rates(...args) }));
import { quoteShipping } from './actions';
const id = '10000000-0000-4000-8000-000000000001';
const product = { id, name: 'Test item', priceCents: 4990, colors: [], stockQuantity: 8, photos: [], widthCm: 10, heightCm: 20, depthCm: 5, weightGrams: 180 };
const input = { locale: 'pt', lines: [{ id, quantity: 2 }], postalCode: 'v6b 1a1' };
beforeEach(() => {
  vi.clearAllMocks(); state.closed = false; state.user = true; state.configured = true; state.allowed = true;
  state.products.mockResolvedValue({ ok: true, products: [product] });
  state.rates.mockResolvedValue([{ serviceCode: 'DOM.EP', name: 'Expedited Parcel', amountCents: 1295, transitDays: 3 }]);
});

test('quotes authenticated valid carts from authoritative product measurements', async () => {
  expect(await quoteShipping(input)).toMatchObject({ ok: true, parcel: { weightKg: .46 }, rates: [{ amountCents: 1295 }] });
  expect(state.rates.mock.calls[0][1]).toBe('V6B1A1');
});
test('refuses unauthenticated requests and forged or unavailable products before accessing the carrier', async () => {
  state.user = false;
  expect(await quoteShipping(input)).toMatchObject({ error: 'signIn' });
  expect(state.products).not.toHaveBeenCalled();
  state.user = true;
  expect(await quoteShipping({ ...input, postalCode: '12345' })).toMatchObject({ error: 'invalidPostalCode' });
  expect(await quoteShipping({ ...input, lines: [{ id, quantity: 9 }] })).toMatchObject({ error: 'products' });
  state.products.mockResolvedValue({ ok: true, products: [] });
  expect(await quoteShipping(input)).toMatchObject({ error: 'products' });
  expect(state.rates).not.toHaveBeenCalled();
});
test('missing configuration, package data, no services and provider outages remain explicit failures', async () => {
  state.configured = false;
  expect(await quoteShipping(input)).toMatchObject({ error: 'configuration' });
  state.configured = true;
  state.products.mockResolvedValueOnce({ ok: true, products: [{ ...product, weightGrams: null }] });
  expect(await quoteShipping(input)).toMatchObject({ error: 'missingMeasurements' });
  state.rates.mockResolvedValueOnce([]);
  expect(await quoteShipping(input)).toMatchObject({ error: 'noServices' });
  state.rates.mockRejectedValueOnce(new Error('isolated-secret-provider-error'));
  expect(await quoteShipping(input)).toEqual({ ok: false, error: 'providerUnavailable' });
});

test('an account over its quote limit never reaches the carrier', async () => {
  state.allowed = false;
  expect(await quoteShipping(input)).toEqual({ ok: false, error: 'providerUnavailable' });
  expect(state.slots).toHaveBeenCalledWith('shipping_quote');
  expect(state.products).not.toHaveBeenCalled();
  expect(state.rates).not.toHaveBeenCalled();
  // Visitors are refused before a slot is even asked for.
  state.user = false; state.slots.mockClear();
  expect(await quoteShipping(input)).toMatchObject({ error: 'signIn' });
  expect(state.slots).not.toHaveBeenCalled();
});

test('under maintenance no quote reaches the carrier', async () => {
  state.closed = true;
  expect(await quoteShipping(input)).toMatchObject({ ok: false, error: 'providerUnavailable' });
  expect(state.products).not.toHaveBeenCalled();
  expect(state.rates).not.toHaveBeenCalled();
});
