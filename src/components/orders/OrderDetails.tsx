import { NavigationLink } from '@/components/navigation/NavigationLink';
import type { OrderDetail } from '@/lib/orders/model';
import type { Locale } from '@/i18n/config';
import { localePath } from '@/i18n/config';
import type { OrderDictionary } from '@/i18n/order-dictionaries';
import { formatPrice } from '@/lib/products/format';
import { OrderImage } from './OrderImage';
import { ReceiptDownload } from './ReceiptDownload';
import { orderDate } from './OrderList';

const steps = ['confirmed', 'in_production', 'packing', 'shipped', 'delivered'] as const;
export function OrderDetails({ order, locale, copy, receiptDownload = true }: { order: OrderDetail; locale: Locale; copy: OrderDictionary; receiptDownload?: boolean }) {
  const current = steps.findIndex((step) => step === order.status);
  return <>
    <section className="order-progress" aria-labelledby="order-progress-title">
      <h2 id="order-progress-title">{copy.status[order.status]}</h2>
      {order.status !== 'canceled' ? <ol className="order-timeline" aria-label={copy.progress}>{steps.map((step, index) =>
        <li key={step} className={index <= current ? 'is-complete' : ''} aria-current={index === current ? 'step' : undefined}>
          <span className="order-step-dot" aria-hidden="true">{index <= current ? '✓' : index + 1}</span><span>{copy.status[step]}</span>
          {order.timeline[step] ? <small>{orderDate(order.timeline[step]!, locale)}</small> : null}
        </li>)}</ol> : null}
      {order.estimatedDelivery && !['delivered', 'canceled'].includes(order.status) ? <p>{copy.estimatedDelivery.replace('{date}', orderDate(order.estimatedDelivery, locale))}</p> :
        !['delivered', 'canceled', 'payment_pending'].includes(order.status) ? <p>{copy.estimatePending}</p> : null}
      {order.trackingNumber ? <div className="order-tracking"><p>{copy.tracking}: <strong>{order.trackingNumber}</strong></p>
        {order.trackingUrl ? <a className="btn btn-ghost btn-sm" href={order.trackingUrl} target="_blank" rel="noopener noreferrer">{copy.track}</a> : null}</div> :
        order.status === 'shipped' ? <p>{copy.trackingPending}</p> : null}
      <p className="order-help">{copy.manualUpdates}</p>
    </section>
    <div className="order-detail-grid"><section className="order-section"><h2>{copy.items}</h2>
      <ul className="order-items">{order.items.map((item, index) => <li key={index}>
        <OrderImage src={item.image} /><div>{item.productId ? <NavigationLink href={localePath(locale, '/products/' + item.productId)}>{item.name}</NavigationLink> : <p>{item.name}</p>}
          <p className="order-help">{copy.quantity}: {item.quantity}</p><strong>{formatPrice(item.amountCents, locale)}</strong>
          {item.photos.some((photo) => photo.url) ? <div className="order-photos-sent"><p className="order-help">{copy.customerPhotos}</p>
            <ul>{item.photos.map((photo, photoIndex) => photo.url ? <li key={photo.path}>
              <a href={photo.url} target="_blank" rel="noopener noreferrer" aria-label={copy.openPhoto.replace('{n}', String(photoIndex + 1))}>
                {/* eslint-disable-next-line @next/next/no-img-element -- private, short-lived signed link */}
                <img src={photo.url} alt="" width={72} height={72} loading="lazy" decoding="async" /></a></li> : null)}</ul></div> : null}</div>
      </li>)}</ul>
      <div className="order-address"><h2>{copy.shippingAddress}</h2>{order.recipient ? <address>{order.recipient.name}<br />{order.recipient.line1}<br />
        {order.recipient.line2 ? <>{order.recipient.line2}<br /></> : null}{order.recipient.city}, {order.recipient.province} {order.recipient.postalCode}<br />{order.recipient.country}</address> : <p>{copy.addressUnavailable}</p>}</div>
    </section>
    <aside className="order-section order-summary"><h2>{copy.summary}</h2><dl>
      {([[copy.subtotal, order.subtotalCents], ...(order.discountCents > 0 ? [[order.couponCode ? copy.discount + ' (' + order.couponCode + ')' : copy.discount, -order.discountCents] as const] : []), [copy.shipping, order.shippingCents], ...(order.taxCents > 0 ? [[copy.tax, order.taxCents] as const] : []), [copy.total, order.amountCents]] as const)
        .map(([label, amount]) => <div key={label} className={label === copy.total ? 'order-total' : undefined}><dt>{label}</dt><dd>{amount < 0 ? '−' + formatPrice(-amount, locale) : formatPrice(amount, locale)}</dd></div>)}
      {order.refundedCents > 0 ? <div className="order-refund"><dt>{copy.refunded}</dt><dd>−{formatPrice(order.refundedCents, locale)}</dd></div> : null}
    </dl>{order.shippingService ? <p>{order.shippingService}</p> : null}
      {receiptDownload && order.paymentConfirmed ? <ReceiptDownload href={'/api/orders/' + order.id + '/receipt/?locale=' + locale}
        copy={{ download: copy.receipt.download, downloading: copy.receipt.downloading, downloaded: copy.receipt.downloaded, downloadFailed: copy.receipt.downloadFailed }} /> : null}</aside></div>
  </>;
}
