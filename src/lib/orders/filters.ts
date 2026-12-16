import { z } from '@/lib/zod';
import { adminTabHref } from '@/lib/admin/tabs';
import { localePath, type Locale } from '@/i18n/config';
import { fulfillmentStatuses, orderStatus, ORDER_TIME_ZONE } from './model';
import type Stripe from 'stripe';

// Every stage an order can be in, in the order they come. The filter takes any number of them:
// none means every order. In the address they are one comma list (status=packing,shipped), and the
// filter form may send them repeated (status=packing&status=shipped); both read the same.
export const orderFilterStatuses = ['payment_pending', ...fulfillmentStatuses] as const;
export type OrderFilterStatus = (typeof orderFilterStatuses)[number];
const statusList = z.preprocess((value) => {
  const raw = value === undefined ? [] : Array.isArray(value) ? value : [value];
  return raw.flatMap((item) => typeof item === 'string' ? item.split(',') : [item]).filter((item) => item !== '' && item !== 'all');
}, z.array(z.enum(orderFilterStatuses)).max(orderFilterStatuses.length * 2))
  .transform((list) => orderFilterStatuses.filter((status) => list.includes(status)));
const dateFilter = z.union([z.literal(''), z.iso.date()]).default('');
export const adminOrderFiltersSchema = z.object({
  status: statusList, from: dateFilter, to: dateFilter,
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, { path: ['to'] });
export type AdminOrderFilters = z.output<typeof adminOrderFiltersSchema>;
export const defaultOrderFilters: AdminOrderFilters = { status: [], from: '', to: '' };

// The same filters with one stage switched on or off (the quick filter above the list).
export function toggleOrderStatus(filters: AdminOrderFilters, status: OrderFilterStatus): AdminOrderFilters {
  const list = filters.status.includes(status) ? filters.status.filter((item) => item !== status) : [...filters.status, status];
  return { ...filters, status: orderFilterStatuses.filter((item) => list.includes(item)) };
}

const timezoneOffset = new Intl.DateTimeFormat('en', { timeZone: ORDER_TIME_ZONE, timeZoneName: 'longOffset' });
function dayStart(utcMidnight: number): number {
  let instant = utcMidnight;
  // Resolve the timezone offset at the local boundary, including days on which
  // the offset changes. Do not assume that every calendar day lasts 24 hours.
  for (let attempt = 0; attempt < 3; attempt++) {
    const zone = timezoneOffset.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value;
    const parts = zone?.match(/^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/);
    const offset = parts ? (parts[1] === '+' ? 1 : -1) * (Number(parts[2]) * 3600 + Number(parts[3]) * 60 + Number(parts[4] ?? 0)) * 1000 : 0;
    const next = utcMidnight - offset;
    if (next === instant) break;
    instant = next;
  }
  return instant / 1000;
}

export function orderCreatedRange(filters: AdminOrderFilters): { gte?: number; lt?: number } | undefined {
  const midnight = (day: string) => Date.parse(day + 'T00:00:00Z');
  return filters.from || filters.to ? {
    ...(filters.from ? { gte: dayStart(midnight(filters.from)) } : {}),
    ...(filters.to ? { lt: dayStart(midnight(filters.to) + 86_400_000) } : {}),
  } : undefined;
}

export function matchesOrderFilters(session: Stripe.Checkout.Session, filters: AdminOrderFilters): boolean {
  const created = orderCreatedRange(filters);
  return (!filters.status.length || filters.status.includes(orderStatus(session)))
    && (created?.gte === undefined || session.created >= created.gte)
    && (created?.lt === undefined || session.created < created.lt);
}

export function orderListHref(locale: Locale, admin: boolean, filters?: AdminOrderFilters, after?: string): string {
  // The admin list is the Orders tab of the dashboard; it opens with the bar of tabs at the top.
  if (admin) return adminTabHref(locale, 'orders', { status: filters?.status.join(','), from: filters?.from, to: filters?.to, after }, after ? 'admin-tabs' : '');
  return localePath(locale, '/orders') + (after ? '?' + new URLSearchParams({ after }).toString() : '');
}
