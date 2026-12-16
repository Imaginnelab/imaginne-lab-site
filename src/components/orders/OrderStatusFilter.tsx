import { NavigationLink } from '@/components/navigation/NavigationLink';
import type { Locale } from '@/i18n/config';
import type { OrderDictionary } from '@/i18n/order-dictionaries';
import { orderFilterStatuses, orderListHref, toggleOrderStatus, type AdminOrderFilters } from '@/lib/orders/filters';

// The quick filter above the orders: one pill per stage, in their colours. A tap turns a stage on
// or off (several may be on at once); "All" turns them all off. The dates set in the panel stay.
export function OrderStatusFilter({ locale, values, copy, labels }: {
  locale: Locale; values: AdminOrderFilters; copy: OrderDictionary['admin']['filters']; labels: OrderDictionary['status'];
}) {
  const none = !values.status.length;
  return <nav className="status-filter-bar" aria-label={copy.quick}>
    <NavigationLink className={'status-filter is-all' + (none ? ' is-on' : '')} aria-current={none ? 'true' : undefined}
      href={orderListHref(locale, true, { ...values, status: [] })}>{copy.all}</NavigationLink>
    {orderFilterStatuses.map((status) => {
      const on = values.status.includes(status);
      return <NavigationLink key={status} className={'status-filter order-status-' + status + (on ? ' is-on' : '')}
        aria-current={on ? 'true' : undefined} href={orderListHref(locale, true, toggleOrderStatus(values, status))}>
        <span className="status-filter-dot" aria-hidden="true" />{labels[status]}</NavigationLink>;
    })}
  </nav>;
}
