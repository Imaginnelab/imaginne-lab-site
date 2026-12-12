import { expect, test, vi } from 'vitest';
import type Stripe from 'stripe';
vi.mock('server-only', () => ({}));
import { refundedCents } from './model';

const session = (value: string | undefined, total = 5000) => ({ amount_total: total, metadata: value === undefined ? {} : { order_refunded_cents: value } }) as unknown as Stripe.Checkout.Session;

test('the refunded amount comes from the webhook record and is never above the total', () => {
  expect(refundedCents(session('1500'))).toBe(1500);
  expect(refundedCents(session(undefined))).toBe(0);
  expect(refundedCents(session('99999', 5000))).toBe(5000);
  for (const forged of ['-1', '1e3', '12.5', ' 10', 'abc', '']) expect(refundedCents(session(forged))).toBe(0);
});
