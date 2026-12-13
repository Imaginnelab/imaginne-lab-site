import type { Locale } from '@/i18n/config';
import type { AdminSectionName } from '@/lib/admin/tabs';
import { OrdersSection } from './OrdersSection';
import { MessagesSection } from './MessagesSection';
import { SecuritySection } from './SecuritySection';

// The list of one server-drawn tab, from the values of the query string.
export function AdminSection({ locale, tab, query }: { locale: Locale; tab: AdminSectionName; query: Record<string, string | string[] | undefined> }) {
  if (tab === 'orders') return <OrdersSection locale={locale} query={query} />;
  if (tab === 'messages') return <MessagesSection locale={locale} query={query} />;
  return <SecuritySection locale={locale} query={query} />;
}
