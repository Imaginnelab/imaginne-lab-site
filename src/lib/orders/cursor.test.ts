import { expect, test } from 'vitest';
import { decodeOrderCursor, encodeOrderCursor, ORDER_CURSOR_BACK } from './cursor';

const position = { id: 'cs_test_private', page: 3, back: ['', 'cs_test_secondpage'] };

test('pagination hides private IDs and remains bound to the verified user and role', () => {
  const cursor = encodeOrderCursor(position, 'customer:owner', 'isolated-key');
  expect(cursor).not.toContain('cs_test_private');
  expect(cursor).not.toContain('cs_test_secondpage');
  expect(decodeOrderCursor(cursor, 'customer:owner', 'isolated-key')).toEqual(position);
  expect(decodeOrderCursor(cursor, 'customer:other', 'isolated-key')).toBeNull();
  expect(decodeOrderCursor(cursor, 'admin:owner', 'isolated-key')).toBeNull();
  expect(decodeOrderCursor(cursor, 'customer:owner', 'rotated-key')).toBeNull();
});

test('only the latest pages are remembered, so the link stays short', () => {
  const back = ['', ...Array.from({ length: 40 }, (_, index) => 'cs_test_' + String(index).padStart(58, '0'))];
  const cursor = encodeOrderCursor({ id: 'cs_test_last', page: 42, back }, 'admin:owner', 'isolated-key');
  expect(cursor.length).toBeLessThanOrEqual(2400);
  const decoded = decodeOrderCursor(cursor, 'admin:owner', 'isolated-key');
  expect(decoded?.page).toBe(42);
  expect(decoded?.back).toEqual(back.slice(-ORDER_CURSOR_BACK));
});

test('tampered and malformed pagination tokens are rejected', () => {
  const cursor = encodeOrderCursor(position, 'customer:owner', 'isolated-key');
  for (const value of [null, ['x'], '../orders', cursor.slice(0, 10) + 'AAAA' + cursor.slice(14), 'x'.repeat(2401)]) {
    expect(decodeOrderCursor(value, 'customer:owner', 'isolated-key')).toBeNull();
  }
  // A page number or history that was never issued is refused too.
  for (const bad of [{ ...position, page: 1 }, { ...position, page: 1.5 }, { ...position, back: ['../x'] }]) {
    expect(decodeOrderCursor(encodeOrderCursor(bad, 'customer:owner', 'isolated-key'), 'customer:owner', 'isolated-key')).toBeNull();
  }
});
