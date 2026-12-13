import { notFound, redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/admin/guard';
import { isLocale, localePath } from '@/i18n/config';
import { getOrderDictionary } from '@/i18n/order-dictionaries';
import { listAdminOrders } from '@/lib/orders/queries';
import { AdminSectionNav } from '@/components/admin/AdminSections';
import { OrderList, orderDate } from '@/components/orders/OrderList';
import { AdminOrderFilters } from '@/components/orders/AdminOrderFilters';
import { adminOrderFiltersSchema, defaultOrderFilters } from '@/lib/orders/filters';
import '@/styles/orders.css';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ after?: string | string[]; status?: string | string[]; from?: string | string[]; to?: string | string[] }> };
export default async function AdminOrdersPage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  // The layout already refuses visitors; a page must not depend on that alone.
  await requireAdminPage(locale);
  const query = await searchParams;
  const input = { status: query.status, from: query.from, to: query.to };
  const parsed = adminOrderFiltersSchema.safeParse(input);
  const values = parsed.success ? parsed.data : {
    ...defaultOrderFilters,
    from: typeof query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : '',
    to: typeof query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : '',
  };
  const [copy, result] = await Promise.all([getOrderDictionary(locale), listAdminOrders(query.after, input)]);
  if (!result.ok && result.error === 'signIn') redirect(localePath(locale));
  return <article className="orders-page admin-orders-page wrap">
    <AdminSectionNav locale={locale} current="orders" />
    <header className="admin-list-head">
      <div><h1>{copy.admin.title}</h1><p className="orders-intro">{copy.admin.intro}</p></div>
      <AdminOrderFilters key={JSON.stringify(values)} locale={locale} values={values} copy={copy.admin.filters} labels={copy.status}
        dates={{ from: values.from ? orderDate(values.from, locale) : '', to: values.to ? orderDate(values.to, locale) : '' }} />
    </header>
    <p className="orders-test-notice">{copy.testNotice}</p>
    <OrderList result={result} copy={copy} locale={locale} admin filters={values} />
  </article>;
}
