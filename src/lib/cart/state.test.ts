import { expect, test } from 'vitest';
import { addLine, parseCart, setLinePhotos, setLineQuantity, subtractPurchasedLines } from './state';
import { MAX_CART_ITEMS, MAX_CART_QUANTITY } from '@/lib/products/input';

const id = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
test('stored cart data cannot supply prices, invalid IDs, duplicate lines or unbounded quantities', () => {
  for (const value of [null, '{', '{}', JSON.stringify([{ id, quantity: 1, price: 1 }]),
    JSON.stringify([{ id: '<script>', quantity: 1 }]), JSON.stringify([{ id, quantity: -1 }]),
    JSON.stringify([{ id, quantity: 1.5 }]), JSON.stringify([{ id, quantity: 100 }]),
    JSON.stringify([{ id, quantity: 1 }, { id, quantity: 2 }]), 'x'.repeat(10_001)]) {
    expect(parseCart(value)).toEqual([]);
  }
  expect(parseCart(JSON.stringify([{ id, quantity: 2 }]))).toEqual([{ id, quantity: 2 }]);
});
test('adding merges the existing line and caps its quantity; a full cart cannot grow', () => {
  const initial = [{ id, quantity: 2 }];
  expect(addLine(initial, id, 3)).toEqual([{ id, quantity: 5 }]);
  expect(addLine(initial, id, 99)).toEqual([{ id, quantity: MAX_CART_QUANTITY }]);
  expect(addLine(initial, other, 1)).toEqual([...initial, { id: other, quantity: 1 }]);
  expect(initial).toEqual([{ id, quantity: 2 }]);
  const full = Array.from({ length: MAX_CART_ITEMS }, (_, i) => ({ id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, quantity: 1 }));
  expect(addLine(full, '20000000-0000-4000-8000-000000000001', 1)).toBe(full);
  expect(addLine(full, id, 1)[0].quantity).toBe(2);
});
test('quantity changes and removal preserve other lines and reject invalid input', () => {
  const initial = [{ id, quantity: 2 }, { id: other, quantity: 1 }];
  expect(setLineQuantity(initial, { id }, 5)).toEqual([{ id, quantity: 5 }, initial[1]]);
  expect(setLineQuantity(initial, { id }, 0)).toEqual([initial[1]]);
  for (const quantity of [-1, NaN, Infinity, 1.5, 100]) expect(setLineQuantity(initial, { id }, quantity)).toBe(initial);
  for (const quantity of [0, -1, 1.5, 100]) expect(addLine(initial, id, quantity)).toBe(initial);
});

test('colours of the same product form distinct lines and persist only their IDs', () => {
  const pink = '30000000-0000-4000-8000-000000000001', white = '30000000-0000-4000-8000-000000000002';
  const one = addLine([], id, 2, pink);
  const two = addLine(one, id, 1, white);
  expect(two).toEqual([{ id, colorId: pink, quantity: 2 }, { id, colorId: white, quantity: 1 }]);
  expect(addLine(two, id, 3, pink)).toEqual([{ id, colorId: pink, quantity: 5 }, two[1]]);
  expect(setLineQuantity(two, { id, colorId: white }, 4)).toEqual([one[0], { id, colorId: white, quantity: 4 }]);
  expect(setLineQuantity(two, { id, colorId: pink }, 0)).toEqual([two[1]]);
  expect(parseCart(JSON.stringify(two))).toEqual(two);
  expect(parseCart(JSON.stringify([one[0], one[0]]))).toEqual([]);
  expect(addLine(two, id, 1, 'forged')).toBe(two);
});


test('paid quantities are subtracted only from the matching product and colour', () => {
  const pink = '30000000-0000-4000-8000-000000000001', white = '30000000-0000-4000-8000-000000000002';
  const cart = [{ id, colorId: pink, quantity: 5 }, { id, colorId: white, quantity: 2 }, { id: other, quantity: 1 }];
  expect(subtractPurchasedLines(cart, [{ id, colorId: pink, quantity: 2 }])).toEqual([{ ...cart[0], quantity: 3 }, cart[1], cart[2]]);
  expect(subtractPurchasedLines(cart, [{ id, colorId: pink, quantity: 5 }])).toEqual([cart[1], cart[2]]);
  expect(subtractPurchasedLines(cart, [{ id, colorId: pink, quantity: 9 }])).toEqual([cart[1], cart[2]]);
  expect(subtractPurchasedLines(cart, [{ id: other, quantity: 1 }])).toEqual([cart[0], cart[1]]);
  expect(subtractPurchasedLines(cart, [{ id, quantity: -1 }])).toBe(cart);
  expect(cart[0].quantity).toBe(5);
});

test('custom colours are one to four filaments and a note, never together with a listed colour', () => {
  const pink = '30000000-0000-4000-8000-000000000001';
  const filament = (n: number) => `60000000-0000-4000-8000-00000000000${n}`;
  const one = addLine([], id, 1, null, { filaments: [filament(1), filament(2)], note: '  base azul ' });
  expect(one).toEqual([{ id, quantity: 1, filaments: [filament(1), filament(2)], note: 'base azul' }]);
  expect(addLine(one, id, 2, null, { filaments: [filament(1), filament(2)], note: 'BASE AZUL' })).toEqual([{ ...one[0], quantity: 3 }]);
  // Another order, another note or no note is another line.
  expect(addLine(one, id, 1, null, { filaments: [filament(2), filament(1)], note: 'base azul' })).toHaveLength(2);
  expect(addLine(one, id, 1, null, { filaments: [filament(1), filament(2)] })).toHaveLength(2);
  expect(addLine(one, id, 1, pink, { filaments: [filament(3)] })).toBe(one);
  for (const filaments of [[], [filament(1), filament(1)], [1, 2, 3, 4, 5].map(filament), ['Verde']]) expect(addLine(one, id, 1, null, { filaments })).toBe(one);
  expect(addLine(one, id, 1, null, { filaments: [filament(3)], note: 'x'.repeat(201) })).toBe(one);
  expect(addLine(one, id, 1, null, { filaments: [filament(3)], note: 'a\u0007b' })).toBe(one);
  expect(setLineQuantity(one, { id, filaments: [filament(1), filament(2)], note: 'base azul' }, 0)).toEqual([]);
  expect(parseCart(JSON.stringify([{ id, quantity: 1, colorId: pink, filaments: [filament(1)] }]))).toEqual([]);
  expect(parseCart(JSON.stringify([{ id, quantity: 1, note: 'sem filamento' }]))).toEqual([]);
  expect(parseCart(JSON.stringify([{ id, quantity: 1, custom: 'Roxo' }]))).toEqual([]);
});

test('photos of a line are stored paths only, at most four, and survive a reload', () => {
  const owner = '40000000-0000-4000-8000-000000000001';
  const photo = (n: number) => `${owner}/50000000-0000-4000-8000-00000000000${n}.jpg`;
  const lines = addLine([], id, 1);
  const withPhotos = setLinePhotos(lines, { id }, [photo(1), photo(2), photo(1)]);
  expect(withPhotos).toEqual([{ id, quantity: 1, photos: [photo(1), photo(2)] }]);
  expect(parseCart(JSON.stringify(withPhotos))).toEqual(withPhotos);
  expect(setLinePhotos(lines, { id }, ['../other/file.jpg'])).toBe(lines);
  expect(setLinePhotos(lines, { id }, [1, 2, 3, 4, 5].map(photo))).toBe(lines);
  expect(setLinePhotos(withPhotos, { id }, [])).toEqual(lines);
});
