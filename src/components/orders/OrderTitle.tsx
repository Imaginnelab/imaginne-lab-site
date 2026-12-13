import type { Locale } from '@/i18n/config';
import type { OrderDictionary } from '@/i18n/order-dictionaries';
import type { OrderDetail } from '@/lib/orders/model';
import { orderDate } from './OrderList';

// The order number with the day it was placed beside it, at the top of the page.
export function OrderTitle({ order, locale, copy }: { order: Pick<OrderDetail, 'number' | 'createdAt'>; locale: Locale; copy: OrderDictionary }) {
  return <header className="order-title">
    <h1>{copy.number.replace('{number}', order.number)}</h1>
    <p className="order-date"><span>{copy.placedOn}</span> <time dateTime={order.createdAt}>{orderDate(order.createdAt, locale)}</time></p>
  </header>;
}
