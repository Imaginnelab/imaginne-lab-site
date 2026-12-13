import { Suspense } from 'react';
import { intlLocale, type Locale } from '@/i18n/config';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { getOrderDictionary } from '@/i18n/order-dictionaries';
import { securityEventCounts } from '@/lib/security/admin-log';
import { contactMessageCounts } from '@/lib/contact/admin';
import { countAdminOrders } from '@/lib/orders/queries';
import { fill } from '@/lib/admin/client/text';
import type { AdminSectionName } from '@/lib/admin/tabs';

// What the bar of tabs shows for the lists drawn on the server: the name and how many items each has.
export type AdminSectionTab = { name: AdminSectionName; label: string; note: string; count: React.ReactNode };

// Orders live in Stripe, which takes longer to count: their number arrives after the rest of the page.
async function OrdersCount({ locale }: { locale: Locale }) {
  const counted = await countAdminOrders();
  if (!counted) return null;
  return <span className="admin-tab-count">{new Intl.NumberFormat(intlLocale[locale]).format(counted.count)}{counted.more ? '+' : ''}</span>;
}

export async function adminSectionTabs(locale: Locale): Promise<AdminSectionTab[]> {
  const [t, orders, messages, security] = await Promise.all([getAdminDictionary(locale), getOrderDictionary(locale), contactMessageCounts(), securityEventCounts()]);
  const number = (n: number) => new Intl.NumberFormat(intlLocale[locale]).format(n);
  const total = (label: string, n: number) => fill(t.interface.tabCount, { label, n: number(n) });
  const pending = messages.pending ? (messages.pending === 1 ? t.messages.countOne : fill(t.messages.count, { n: messages.pending })) : '';
  const recent = security.recent ? fill(t.security.recent, { n: security.recent }) : '';
  return [
    { name: 'orders', label: orders.admin.title, note: '', count: <Suspense fallback={null}><OrdersCount locale={locale} /></Suspense> },
    // Messages still to answer and alerts of the last day colour the number, and are read out with it.
    { name: 'messages', label: t.messages.open, note: [total(t.messages.open, messages.total), pending].filter(Boolean).join(' · '),
      count: <span className={'admin-tab-count' + (messages.pending ? ' is-attention' : '')}>{number(messages.total)}</span> },
    { name: 'security', label: t.security.open, note: [total(t.security.open, security.total), recent].filter(Boolean).join(' · '),
      count: <span className={'admin-tab-count' + (security.recent ? ' is-alert' : '')}>{number(security.total)}</span> },
  ];
}
