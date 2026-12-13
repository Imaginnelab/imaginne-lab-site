import { NavigationLink } from '@/components/navigation/NavigationLink';
import { localePath, type Locale } from '@/i18n/config';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { getOrderDictionary } from '@/i18n/order-dictionaries';
import { recentSecurityEvents } from '@/lib/security/admin-log';
import { pendingContactMessages } from '@/lib/contact/admin';
import { fill } from '@/lib/admin/client/text';

export type AdminSection = 'products' | 'coupons' | 'orders' | 'messages' | 'security';
export type AdminSectionCopy = { tabs: string; products: string; coupons: string; orders: string; messages: string; security: string; pending: string; pendingOne: string; alerts: string };
export type AdminSectionCounts = { messages: number; alerts: number };

// The sections of the admin that live on their own page. On the dashboard they sit in the same
// bar as the Products and Coupons tabs; on their pages the whole bar is links, the current one marked.
export function AdminSectionLinks({ locale, copy, counts, current }: { locale: Locale; copy: AdminSectionCopy; counts: AdminSectionCounts; current?: AdminSection }) {
  const messages = counts.messages ? (counts.messages === 1 ? copy.pendingOne : fill(copy.pending, { n: counts.messages })) : '';
  const alerts = counts.alerts ? fill(copy.alerts, { n: counts.alerts }) : '';
  const tab = (section: AdminSection, label: string, badge: number, note: string, id?: string) => <NavigationLink key={section} id={id}
    className={'admin-tab admin-tab-link' + (section === 'security' && badge ? ' is-alert' : '')} href={localePath(locale, '/admin/' + section)}
    aria-current={current === section ? 'page' : undefined} aria-label={note ? label + ' · ' + note : undefined}>
    <span className="admin-tab-label" data-label={label}><span>{label}</span></span>
    {badge ? <span className="admin-tab-count is-attention" aria-hidden="true">{badge}</span> : null}
  </NavigationLink>;
  return <>
    {tab('orders', copy.orders, 0, '')}
    {tab('messages', copy.messages, counts.messages, messages, 'admin-messages-link')}
    {tab('security', copy.security, counts.alerts, alerts, 'admin-security-link')}
  </>;
}

export async function adminSections(locale: Locale): Promise<{ copy: AdminSectionCopy; counts: AdminSectionCounts }> {
  const [t, orders, alerts, messages] = await Promise.all([getAdminDictionary(locale), getOrderDictionary(locale), recentSecurityEvents(), pendingContactMessages()]);
  return {
    copy: { tabs: t.interface.tabs, products: t.interface.tabProducts, coupons: t.interface.tabCoupons, orders: orders.admin.title, messages: t.messages.open,
      security: t.security.open, pending: t.messages.count, pendingOne: t.messages.countOne, alerts: t.security.recent },
    counts: { messages, alerts },
  };
}

// The bar at the top of the Orders, Messages and Security pages: every section as a link.
export async function AdminSectionNav({ locale, current }: { locale: Locale; current: AdminSection }) {
  const { copy, counts } = await adminSections(locale);
  const panel = (section: 'products' | 'coupons', label: string) => <NavigationLink className="admin-tab admin-tab-link" href={localePath(locale, '/admin') + '#' + section}>
    <span className="admin-tab-label" data-label={label}><span>{label}</span></span></NavigationLink>;
  return <nav className="admin-tabs admin-tabs-nav" aria-label={copy.tabs}>
    {panel('products', copy.products)}{panel('coupons', copy.coupons)}
    <AdminSectionLinks locale={locale} copy={copy} counts={counts} current={current} />
  </nav>;
}
