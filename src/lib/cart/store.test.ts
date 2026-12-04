import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CART_KEY } from './state';

const id = '10000000-0000-4000-8000-000000000001';
const colorId = '30000000-0000-4000-8000-000000000001';
const purchase = { id: 'cs_test_paidcart', lines: [{ id, colorId, quantity: 2 }] };
let storage: Map<string, string>;
beforeEach(() => {
  vi.resetModules(); storage = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal('navigator', {});
});
afterEach(() => vi.unstubAllGlobals());

test('a paid purchase cleans its quantities once, including after module reload, and preserves later additions', async () => {
  const cart = await import('./store');
  storage.set(CART_KEY, JSON.stringify([{ id, colorId, quantity: 5 }]));
  cart.rememberCartCheckout(purchase.id);
  await cart.removePurchasedFromCart(purchase);
  expect(JSON.parse(storage.get(CART_KEY)!)).toEqual([{ id, colorId, quantity: 3 }]);
  cart.addToCart(id, 1, colorId);
  await cart.removePurchasedFromCart(purchase);
  expect(cart.cartSnapshot()).toEqual([{ id, colorId, quantity: 4 }]);
  vi.resetModules();
  await (await import('./store')).removePurchasedFromCart(purchase);
  expect(JSON.parse(storage.get(CART_KEY)!)).toEqual([{ id, colorId, quantity: 4 }]);
});

test('opening a paid return for a checkout not started by this browser does not change its cart', async () => {
  const cart = await import('./store');
  storage.set(CART_KEY, JSON.stringify([{ id, colorId, quantity: 5 }]));
  await cart.removePurchasedFromCart(purchase);
  expect(JSON.parse(storage.get(CART_KEY)!)).toEqual([{ id, colorId, quantity: 5 }]);
});

test('a blocked storage still permits one cleanup of an in-memory cart', async () => {
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
  const cart = await import('./store');
  cart.addToCart(id, 3, colorId); cart.rememberCartCheckout(purchase.id);
  await cart.removePurchasedFromCart(purchase); await cart.removePurchasedFromCart(purchase);
  expect(cart.cartSnapshot()).toEqual([{ id, colorId, quantity: 1 }]);
});
