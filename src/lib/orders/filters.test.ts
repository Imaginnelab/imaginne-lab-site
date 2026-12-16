import { expect, test } from 'vitest';
import type Stripe from 'stripe';
import { adminOrderFiltersSchema, matchesOrderFilters, orderCreatedRange, orderListHref, toggleOrderStatus } from './filters';

const session = (time: string, status = 'confirmed') => ({ created: Date.parse(time) / 1000, status: 'complete', payment_status: 'paid', metadata: { order_status: status } } as unknown as Stripe.Checkout.Session);

test('empty filters include every status and do not constrain creation date', () => {
  const filters = adminOrderFiltersSchema.parse({});
  expect(filters).toEqual({ status: [], from: '', to: '' });
  expect(adminOrderFiltersSchema.parse({ status: 'all' }).status).toEqual([]);
  expect(orderCreatedRange(filters)).toBeUndefined();
  expect(matchesOrderFilters(session('2026-11-08T12:00:00Z', 'delivered'), filters)).toBe(true);
});

test('single-day filters include midnight through the final second in the list timezone', () => {
  const filters = adminOrderFiltersSchema.parse({ status: 'shipped', from: '2026-11-08', to: '2026-11-08' });
  expect(matchesOrderFilters(session('2026-11-08T02:59:59Z', 'shipped'), filters)).toBe(false);
  expect(matchesOrderFilters(session('2026-11-08T03:00:00Z', 'shipped'), filters)).toBe(true);
  expect(matchesOrderFilters(session('2026-11-09T02:59:59Z', 'shipped'), filters)).toBe(true);
  expect(matchesOrderFilters(session('2026-11-09T03:00:00Z', 'shipped'), filters)).toBe(false);
  expect(matchesOrderFilters(session('2026-11-08T12:00:00Z', 'packing'), filters)).toBe(false);
});

test('one-sided date ranges are supported', () => {
  expect(orderCreatedRange(adminOrderFiltersSchema.parse({ from: '2026-11-08' }))).toEqual({ gte: Date.parse('2026-11-08T03:00:00Z') / 1000 });
  expect(orderCreatedRange(adminOrderFiltersSchema.parse({ to: '2026-11-08' }))).toEqual({ lt: Date.parse('2026-11-09T03:00:00Z') / 1000 });
});

test('calendar-day boundaries follow the configured timezone even across historical offset changes', () => {
  const range = orderCreatedRange(adminOrderFiltersSchema.parse({ from: '2018-11-04', to: '2018-11-04' }));
  expect(range).toEqual({ gte: Date.parse('2018-11-04T03:00:00Z') / 1000, lt: Date.parse('2018-11-05T02:00:00Z') / 1000 });
});

test('several statuses: a comma list or repeated fields, kept once each in stage order', () => {
  const comma = adminOrderFiltersSchema.parse({ status: 'shipped,confirmed,shipped' });
  expect(comma.status).toEqual(['confirmed', 'shipped']);
  expect(adminOrderFiltersSchema.parse({ status: ['shipped', 'confirmed'] }).status).toEqual(['confirmed', 'shipped']);
  expect(matchesOrderFilters(session('2026-11-08T12:00:00Z', 'shipped'), comma)).toBe(true);
  expect(matchesOrderFilters(session('2026-11-08T12:00:00Z', 'confirmed'), comma)).toBe(true);
  expect(matchesOrderFilters(session('2026-11-08T12:00:00Z', 'packing'), comma)).toBe(false);
  expect(toggleOrderStatus(comma, 'packing').status).toEqual(['confirmed', 'packing', 'shipped']);
  expect(toggleOrderStatus(comma, 'shipped').status).toEqual(['confirmed']);
  expect(orderListHref('en', true, comma)).toBe('/admin/?tab=orders&status=confirmed%2Cshipped');
});

test('invalid statuses, oversized lists, impossible dates and reversed ranges are rejected', () => {
  for (const value of [{ status: 'refunded' }, { status: 'shipped,refunded' }, { status: ['shipped', 7] }, { status: Array(20).fill('shipped') }, { from: '2026-02-30' }, { from: '2026-11-09', to: '2026-11-08' }, { to: 'yesterday' }, { user_id: 'other' }]) {
    expect(adminOrderFiltersSchema.safeParse(value).success).toBe(false);
  }
});

test('pagination and newest-order URLs preserve active filters in every locale', () => {
  const filters = adminOrderFiltersSchema.parse({ status: 'shipped', from: '2026-11-01', to: '2026-11-08' });
  expect(orderListHref('pt', true, filters, 'cursor')).toBe('/pt/admin/?tab=orders&status=shipped&from=2026-11-01&to=2026-11-08&after=cursor#admin-tabs');
  expect(orderListHref('en', true, filters)).toBe('/admin/?tab=orders&status=shipped&from=2026-11-01&to=2026-11-08');
  expect(orderListHref('pt', true, adminOrderFiltersSchema.parse({}))).toBe('/pt/admin/?tab=orders');
  expect(orderListHref('fr', false, filters, 'cursor')).toBe('/fr/orders/?after=cursor');
});
