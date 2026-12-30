import { expect, test } from 'vitest';
import { prepareCheckoutCart } from './cart';
import { checkoutSchema } from './schema';
import type { CartProductDTO } from '@/lib/products/types';

const id = '10000000-0000-4000-8000-000000000001';
const colorId = '30000000-0000-4000-8000-000000000001';
const secondColor = '30000000-0000-4000-8000-000000000002';
const product: CartProductDTO = { id, name: 'Vaso', description: 'Peça', price: '$49.90', priceCents: 4990,
  photos: ['/vase.jpg'], modelUrl: null, modelBytes: null, featured: false, stockQuantity: 8, customerPhoto: false, customColors: false, filaments: [],
  colors: [{ id: colorId, name: 'Rosa', hex: '#FFC0CB', extra_hexes: [], locale: 'pt' }, { id: secondColor, name: 'Branco', hex: '#FFFFFF', extra_hexes: [], locale: 'pt' }] };

test('computes every amount from the catalogue and keeps selected colour IDs', () => {
  const result = prepareCheckoutCart([{ id, colorId, quantity: 2 }], [product], 'pt');
  expect(result).toMatchObject({ ok: true, subtotalCents: 9980, lines: [{ unitAmount: 4990, colorId, colorName: 'Rosa' }] });
});

test('adds quantities across colours before comparing product stock', () => {
  expect(prepareCheckoutCart([{ id, colorId, quantity: 5 }, { id, colorId: secondColor, quantity: 4 }], [product], 'pt')).toEqual({ ok: false, error: 'stock' });
});

test('rejects missing products, quotes, invalid prices, removed colours and missing selections', () => {
  const line = [{ id, colorId, quantity: 1 }];
  expect(prepareCheckoutCart(line, [], 'pt')).toMatchObject({ error: 'productUnavailable' });
  for (const priceCents of [null, -1, 0, 2.5, NaN]) expect(prepareCheckoutCart(line, [{ ...product, priceCents }], 'pt')).toMatchObject({ error: 'productUnavailable' });
  expect(prepareCheckoutCart([{ id, quantity: 1 }], [product], 'pt')).toMatchObject({ error: 'colorUnavailable' });
  expect(prepareCheckoutCart(line, [{ ...product, colors: [] }], 'pt')).toMatchObject({ error: 'colorUnavailable' });
  expect(prepareCheckoutCart(line, [{ ...product, stockQuantity: 0 }], 'pt')).toMatchObject({ error: 'stock' });
});

test('unknown stock allows made-to-order pieces but amounts remain bounded', () => {
  expect(prepareCheckoutCart([{ id, colorId, quantity: 9 }], [{ ...product, stockQuantity: null }], 'pt').ok).toBe(true);
  expect(prepareCheckoutCart([{ id, colorId, quantity: 9 }], [{ ...product, stockQuantity: null, priceCents: 100_000_000 }], 'pt')).toMatchObject({ error: 'invalid' });
});

test('input rejects forged prices, duplicate lines, empty carts and oversized quantities', () => {
  const input = { locale: 'pt', lines: [{ id, colorId, quantity: 1 }], subtotalCents: 4990, requestId: '40000000-0000-4000-8000-000000000001' };
  expect(checkoutSchema.safeParse(input).success).toBe(true);
  for (const lines of [[], [{ id, colorId, quantity: 100 }], [{ id, quantity: 1, price: 1 }], [input.lines[0], input.lines[0]]]) {
    expect(checkoutSchema.safeParse({ ...input, lines }).success).toBe(false);
  }
});

test('custom colours are active filaments of the studio, only where the product accepts them, named in the order', () => {
  const green = { id: '60000000-0000-4000-8000-000000000001', name: 'Green', hex: '#00AA00', material: 'PETG' as const };
  const blue = { id: '60000000-0000-4000-8000-000000000002', name: 'Blue', hex: '#0000FF', material: 'PLA' as const };
  const open = { ...product, customColors: true, filaments: [green, blue] };
  const line = { id, filaments: [blue.id, green.id], quantity: 1 };
  expect(prepareCheckoutCart([line], [{ ...product, filaments: [green, blue] }], 'pt')).toEqual({ ok: false, error: 'colorUnavailable' });
  expect(prepareCheckoutCart([{ ...line, colorId }], [open], 'pt')).toEqual({ ok: false, error: 'colorUnavailable' });
  // A filament removed or hidden meanwhile.
  expect(prepareCheckoutCart([line], [{ ...open, filaments: [green] }], 'pt')).toEqual({ ok: false, error: 'colorUnavailable' });
  // A note needs filaments.
  expect(prepareCheckoutCart([{ id, colorId, note: 'oi', quantity: 1 }], [open], 'pt')).toEqual({ ok: false, error: 'invalid' });
  expect(prepareCheckoutCart([{ ...line, note: 'Blue lid' }], [open], 'en')).toMatchObject({ ok: true,
    lines: [{ colorName: 'Custom colours: Blue (PLA), Green (PETG) (Note: Blue lid)', customFilaments: [blue, green], note: 'Blue lid' }] });
  expect(prepareCheckoutCart([line], [open], 'pt')).toMatchObject({ ok: true, lines: [{ colorName: 'Cores personalizadas: Blue (PLA), Green (PETG)' }] });
});

test('a product made from the buyer photo needs one; other products drop stray photos', () => {
  const photo = '40000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001.jpg';
  const frame = { ...product, customerPhoto: true };
  expect(prepareCheckoutCart([{ id, colorId, quantity: 1 }], [frame], 'pt')).toEqual({ ok: false, error: 'photosRequired' });
  expect(prepareCheckoutCart([{ id, colorId, quantity: 1, photos: [photo] }], [frame], 'pt')).toMatchObject({ ok: true, lines: [{ customerPhotos: [photo] }] });
  expect(prepareCheckoutCart([{ id, colorId, quantity: 1, photos: [photo] }], [product], 'pt')).toMatchObject({ ok: true, lines: [{ customerPhotos: [] }] });
});
