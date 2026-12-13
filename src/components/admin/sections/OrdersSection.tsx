import { redirect } from 'next/navigation';
import { localePath, type Locale } from '@/i18n/config';
import { getOrderDictionary } from '@/i18n/order-dictionaries';
import { listAdminOrders } from '@/lib/orders/queries';
import { OrderList, orderDate } from '@/components/orders/OrderList';
import { AdminOrderFilters } from '@/components/orders/AdminOrderFilters';
import { adminOrderFiltersSchema, defaultOrderFilters } from '@/lib/orders/filters';

export type OrdersQuery = { after?: string | string[]; status?: string | string[]; from?: string | string[]; to?: string | string[] };

// The Orders tab: every order of the store, newest first, twenty a page, with filters.
export async function OrdersSection({ locale, query }: { locale: Locale; query: OrdersQuery }) {
  const input = { status: query.status, from: query.from, to: query.to };
  const parsed = adminOrderFiltersSchema.safeParse(input);
  const values = parsed.success ? parsed.data : {
    ...defaultOrderFilters,
    from: typeof query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : '',
    to: typeof query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : '',
  };
  const [copy, result] = await Promise.all([getOrderDictionary(locale), listAdminOrders(query.after, input)]);
  if (!result.ok && result.error === 'signIn') redirect(localePath(locale));
  return <div className="orders-page admin-orders-page admin-section">
    <header className="admin-list-head">
      <div><h2 className="admin-section-title">{copy.admin.title}</h2><p className="orders-intro">{copy.admin.intro}</p></div>
      <AdminOrderFilters key={JSON.stringify(values)} locale={locale} values={values} copy={copy.admin.filters} labels={copy.status}
        dates={{ from: values.from ? orderDate(values.from, locale) : '', to: values.to ? orderDate(values.to, locale) : '' }} />
    </header>
    <p className="orders-test-notice">{copy.testNotice}</p>
    <OrderList result={result} copy={copy} locale={locale} admin filters={values} />
  </div>;
}
