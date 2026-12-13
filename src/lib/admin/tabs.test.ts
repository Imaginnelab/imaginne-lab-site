import { expect, test } from 'vitest';
import { adminTabHref, adminTabName, isAdminSection } from './tabs';

test('the tab comes from the query string and anything unknown opens Products', () => {
  expect(adminTabName('messages')).toBe('messages');
  for (const value of [undefined, '', 'orders ', ['orders'], 'admin', 'constructor']) expect(adminTabName(value)).toBe('products');
  expect(isAdminSection('security')).toBe(true);
  expect(isAdminSection('coupons')).toBe(false);
});

test('links keep only the keys of their own tab, in every language', () => {
  expect(adminTabHref('pt', 'products')).toBe('/pt/admin/');
  expect(adminTabHref('en', 'coupons', { page: 3 })).toBe('/admin/?tab=coupons');
  expect(adminTabHref('fr', 'messages', { page: 2, after: 'x', status: 'shipped' }, 'admin-tabs')).toBe('/fr/admin/?tab=messages&page=2#admin-tabs');
  expect(adminTabHref('pt', 'security', { alerts: 2, activity: '', tab: 'orders' })).toBe('/pt/admin/?tab=security&alerts=2');
  expect(adminTabHref('pt', 'orders', { status: 'shipped', next: 'https://evil.example' })).toBe('/pt/admin/?tab=orders&status=shipped');
});
