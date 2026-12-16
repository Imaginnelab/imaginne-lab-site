import { NavigationLink } from '@/components/navigation/NavigationLink';
import { CheckPaymentStatus } from '@/components/checkout/CheckPaymentStatus';
import { intlLocale, localePath, type Locale } from '@/i18n/config';
import type { OrderDictionary } from '@/i18n/order-dictionaries';
import type { OrderListResult, OrderSummary } from '@/lib/orders/model';
import { Pager } from '@/components/navigation/Pager';
import { ORDER_TIME_ZONE } from '@/lib/orders/model';
import { formatPrice } from '@/lib/products/format';
import { OrderImage } from './OrderImage';
import { RowMenu } from '@/components/admin/RowMenu';
import { orderListHref, type AdminOrderFilters } from '@/lib/orders/filters';

export function orderDate(value: string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'medium', timeZone: ORDER_TIME_ZONE }).format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value));
}

export function OrderList({ result, copy, locale, admin = false, filters }: { result: OrderListResult; copy: OrderDictionary; locale: Locale; admin?: boolean; filters?: AdminOrderFilters }) {
  const path = admin ? '/admin/orders' : '/orders';
  if (!result.ok) return <section className="order-empty"><p role="alert">{result.error === 'filters' ? copy.admin.filters.invalid : copy[result.error === 'notFound' ? 'unavailable' : result.error]}</p>
    {result.error === 'unavailable' ? <CheckPaymentStatus label={copy.retry} /> : null}</section>;
  if (!result.orders.length && result.next) return <section className="order-empty"><p>{copy.moreResults}</p>
    <NavigationLink className="btn btn-ghost" href={orderListHref(locale, admin, filters, result.next)}>{copy.older}</NavigationLink></section>;
  const filtered = admin && filters && (filters.status.length || filters.from || filters.to);
  if (!result.orders.length) return <section className="order-empty"><h2>{filtered ? copy.admin.filters.empty : copy.empty}</h2><p>{filtered ? copy.admin.filters.emptyHelp : copy.emptyHelp}</p>
    {!admin ? <NavigationLink className="btn btn-primary" href={localePath(locale, '/products')}>{copy.browse}</NavigationLink> : null}</section>;
  const pager = <Pager copy={copy.pager} page={result.page}
    previous={result.previous === null ? null : { href: orderListHref(locale, admin, filters, result.previous || undefined) }}
    next={result.next ? { href: orderListHref(locale, admin, filters, result.next) } : null} />;
  if (admin) return <><OrderTable orders={result.orders} copy={copy} locale={locale} />{pager}</>;
  return <><ul className="orders-list">{result.orders.map((order) => <li className="order-card" key={order.id}>
    <header className="order-card-head"><div><span>{copy.placedOn}</span><strong>{orderDate(order.createdAt, locale)}</strong></div>
      <div><span>{copy.total}</span><strong>{formatPrice(order.amountCents, locale)}</strong></div>
      <p>{copy.number.replace('{number}', order.number)}</p></header>
    <div className="order-card-body"><OrderImage src={order.image} />
      <div className="order-card-content"><h2 className={'order-status order-status-' + order.status}>{copy.status[order.status]}</h2>
        {order.estimatedDelivery && !['delivered', 'canceled'].includes(order.status) ? <p>{copy.estimatedDelivery.replace('{date}', orderDate(order.estimatedDelivery, locale))}</p> : null}
        <p>{order.preview || copy.items}{order.quantity ? <span className="order-item-count"> · {copy.quantity}: {order.quantity}</span> : null}</p>
      </div>
      <NavigationLink className="btn btn-ghost" href={localePath(locale, path + '/' + order.id)}>{copy.details}</NavigationLink>
    </div>
  </li>)}</ul>{pager}</>;
}

// The administrator's view: one row per order with every fact side by side. When the table no
// longer fits its box, each row turns into a card (see .data-table in orders.css), labels and all.
function OrderTable({ orders, copy, locale }: { orders: OrderSummary[]; copy: OrderDictionary; locale: Locale }) {
  const t = copy.admin.table;
  return <div className="data-table-wrap"><table className="data-table orders-table" aria-label={t.label}>
    <thead><tr>
      <th scope="col">{t.order}</th><th scope="col">{t.date}</th><th scope="col">{t.items}</th><th scope="col">{t.status}</th>
      <th scope="col">{t.delivery}</th><th scope="col" className="is-number">{t.total}</th><th scope="col"><span className="visually-hidden">{t.actions}</span></th>
    </tr></thead>
    <tbody>{orders.map((order) => {
      const open = !['delivered', 'canceled'].includes(order.status);
      return <tr key={order.id}>
        <th scope="row" data-label={t.order}><NavigationLink className="data-table-code orders-table-number" href={localePath(locale, '/admin/orders/' + order.id)}>#{order.number}</NavigationLink></th>
        <td data-label={t.date}><time dateTime={order.createdAt}>{orderDate(order.createdAt, locale)}</time></td>
        <td data-label={t.items}><span className="orders-table-items"><OrderImage src={order.image} />
          <span><span className="orders-table-preview">{order.preview || copy.items}</span>{order.quantity ? <small>{copy.quantity}: {order.quantity}</small> : null}</span></span></td>
        <td data-label={t.status}><span className={'status-pill order-status-' + order.status}>{copy.status[order.status]}</span></td>
        <td data-label={t.delivery}>{order.estimatedDelivery && open ? orderDate(order.estimatedDelivery, locale) : <span className="data-table-none">{t.none}</span>}</td>
        <td data-label={t.total} className="is-number">{formatPrice(order.amountCents, locale)}</td>
        <td className="data-table-action"><RowMenu label={copy.admin.rowActions.replace('{name}', copy.number.replace('{number}', order.number))} items={[
          { key: 'manage', label: copy.admin.edit, href: localePath(locale, '/admin/orders/' + order.id) },
        ]} /></td>
      </tr>;
    })}</tbody>
  </table></div>;
}
