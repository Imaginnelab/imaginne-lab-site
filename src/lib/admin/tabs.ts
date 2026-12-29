import { localePath, type Locale } from '@/i18n/config';

// Every part of the admin is a tab of one page. The tab in use and the state of its list (page,
// filters) are in the query string, so a link, a reload or the back button return to the same place.
export const adminTabNames = ['products', 'coupons', 'filaments', 'orders', 'messages', 'security'] as const;
export type AdminTabName = (typeof adminTabNames)[number];
// The tabs whose list is drawn on the server, only once they are opened.
export const adminSectionNames = ['orders', 'messages', 'security'] as const;
export type AdminSectionName = (typeof adminSectionNames)[number];

// The query string keys each tab keeps. Anything else is left out of the links.
export const adminTabKeys: Record<AdminTabName, readonly string[]> = {
  products: [], coupons: [], filaments: [], orders: ['status', 'from', 'to', 'after'], messages: ['page'], security: ['alerts', 'activity'],
};

export function adminTabName(value: unknown): AdminTabName {
  return typeof value === 'string' && (adminTabNames as readonly string[]).includes(value) ? value as AdminTabName : 'products';
}
export const isAdminSection = (name: AdminTabName): name is AdminSectionName => (adminSectionNames as readonly string[]).includes(name);

export function adminTabHref(locale: Locale, tab: AdminTabName, params: Record<string, string | number | undefined | null> = {}, anchor = ''): string {
  const query = new URLSearchParams();
  if (tab !== 'products') query.set('tab', tab);
  for (const key of adminTabKeys[tab]) {
    const value = params[key];
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  }
  return localePath(locale, '/admin') + (query.size ? '?' + query.toString() : '') + (anchor ? '#' + anchor : '');
}
