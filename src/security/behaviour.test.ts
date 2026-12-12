import { afterEach, expect, test } from 'vitest';
import { parseCart } from '@/lib/cart/state';
import { checkoutSchema } from '@/lib/checkout/schema';
import { contactSchema } from '@/lib/contact/schema';
import { signInSchema } from '@/lib/auth/rules';
import { sessionIdSchema } from '@/lib/checkout/schema';

// Behaviour behind several audit items that had no test of their own (2026-12-12).
const PRODUCT = '10000000-0000-4000-8000-000000000001';
const COLOR = '30000000-0000-4000-8000-000000000001';
const checkout = (overrides: Record<string, unknown>) => ({ locale: 'pt', lines: [{ id: PRODUCT, colorId: COLOR, quantity: 1 }],
  subtotalCents: 4990, requestId: '50000000-0000-4000-8000-000000000001', ...overrides });

afterEach(() => { delete (Object.prototype as Record<string, unknown>).polluted; });

test('SEC-041: keys like __proto__ in outside JSON never reach the prototype', () => {
  const cart = parseCart(`[{"id":"${PRODUCT}","colorId":"${COLOR}","quantity":1,"__proto__":{"polluted":true}}]`);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(cart.every((line) => !Object.prototype.hasOwnProperty.call(line, '__proto__'))).toBe(true);
  expect(checkoutSchema.safeParse(JSON.parse(`{"locale":"pt","lines":[{"id":"${PRODUCT}","colorId":"${COLOR}","quantity":1}],"subtotalCents":4990,"requestId":"50000000-0000-4000-8000-000000000001","__proto__":{"polluted":true}}`)).success).toBe(false);
  expect(contactSchema.safeParse(JSON.parse('{"name":"Ana","email":"ana@example.com","phone":"","message":"Olá, tudo bem?","constructor":{"prototype":{"polluted":true}}}')).success).toBe(false);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
});

test('SEC-120 / SEC-013: amounts and quantities stay small safe integers', () => {
  for (const subtotalCents of [0, -1, 1.5, 100_000_000, Number.MAX_SAFE_INTEGER + 2, Infinity, NaN, '4990', 1e21]) {
    expect(checkoutSchema.safeParse(checkout({ subtotalCents })).success, String(subtotalCents)).toBe(false);
  }
  for (const quantity of [0, -1, 1.5, 100, 2 ** 31, Number.MAX_SAFE_INTEGER, Infinity, '1']) {
    expect(checkoutSchema.safeParse(checkout({ lines: [{ id: PRODUCT, colorId: COLOR, quantity }] })).success, String(quantity)).toBe(false);
  }
  expect(checkoutSchema.safeParse(checkout({})).success).toBe(true);
});

test('SEC-112: e-mails are compared in one form; look-alike Unicode addresses are refused', () => {
  expect(signInSchema.parse({ email: '  Ana@Example.COM ', password: 'x' }).email).toBe('ana@example.com');
  for (const email of ['аna@example.com', 'ana@exаmple.com', 'ａna@example.com', 'ana@example.com​', 'ana\u0000@example.com']) {
    expect(signInSchema.safeParse({ email, password: 'x' }).success, JSON.stringify(email)).toBe(false);
  }
});

test('SEC-101 / SEC-106: values used in headers and URLs cannot carry CR or LF', () => {
  expect(sessionIdSchema.safeParse('cs_test_a\r\nSet-Cookie: x=1').success).toBe(false);
  expect(() => new Headers({ Location: '/pt/\r\nSet-Cookie: x=1' })).toThrow();
  expect(contactSchema.safeParse({ name: 'Ana\r\nBcc: x@example.com', email: 'ana@example.com\r\nBcc: x@example.com', phone: '', message: 'Olá, tudo bem?' }).success).toBe(false);
});

test('SEC-109: validators answer quickly on long hostile input', () => {
  const hostile = ['a'.repeat(100_000) + '!', ('a@' + 'a.'.repeat(30_000)) + '!', '0'.repeat(100_000), ' '.repeat(100_000) + 'x'];
  const started = performance.now();
  for (const value of hostile) {
    signInSchema.safeParse({ email: value, password: value });
    contactSchema.safeParse({ name: value, email: value, phone: value, message: value });
    sessionIdSchema.safeParse(value);
    parseCart(value);
  }
  expect(performance.now() - started).toBeLessThan(1_000);
});
