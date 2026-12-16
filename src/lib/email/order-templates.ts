import type { EmailDictionary } from '@/i18n/email-dictionaries';
import { htmlLang, intlLocale, localePath, type Locale } from '@/i18n/config';
import type { FulfillmentStatus, OrderDetail } from '@/lib/orders/model';
import { ORDER_TIME_ZONE } from '@/lib/orders/model';
import { formatPrice } from '@/lib/products/format';
import { emailButton, emailLayout, emailPanel, emailSteps, esc } from './layout';

// The order e-mails, as subject, HTML and plain text. Pure: the caller reads the order and sends.
export type OrderEmailKind =
  | { kind: 'paid' }
  | { kind: 'status'; status: Exclude<FulfillmentStatus, 'confirmed'> }
  | { kind: 'refund'; amountCents: number; refundedCents: number };
export type RenderedEmail = { subject: string; html: string; text: string };

const STEPS = ['confirmed', 'in_production', 'packing', 'shipped', 'delivered'] as const;
const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export function renderOrderEmail(email: OrderEmailKind, order: OrderDetail, locale: Locale, copy: EmailDictionary, origin: string): RenderedEmail {
  const number = order.number;
  const money = (cents: number) => esc(formatPrice(cents, locale));
  const orderUrl = origin + localePath(locale, '/orders/' + order.id);
  const site = origin + localePath(locale);
  const base = { lang: htmlLang[locale], eyebrow: esc(fill(copy.order, { number })), siteUrl: site, mascotUrl: origin + '/assets/img/email-mascot.png',
    footer: { tagline: esc(copy.footer.tagline), help: esc(copy.footer.help), site: esc(copy.footer.site) } };
  const button = { label: esc(copy.viewOrder), href: esc(orderUrl) };
  const stepLabels = STEPS.map((step) => esc(copy.steps[step]));

  let subject: string, title: string, preheader: string;
  const paragraphs: string[] = [];
  let body = '';
  const notes: string[] = [];

  if (email.kind === 'paid') {
    subject = fill(copy.paid.subject, { number });
    title = copy.paid.title; preheader = copy.paid.preheader;
    const first = order.customerName.trim().split(/\s+/)[0] ?? '';
    paragraphs.push(esc(fill(copy.paid.text, { name: first ? ' ' + first.slice(0, 60) : '' })));
    const lines = order.items.map((item) => ({ label: esc(item.name) + (item.quantity > 1 ? ' &times; ' + item.quantity : ''), value: money(item.amountCents) }));
    const totals = [{ label: esc(copy.labels.subtotal), value: money(order.subtotalCents) },
      ...(order.discountCents > 0 ? [{ label: esc(copy.labels.discount + (order.couponCode ? ' (' + order.couponCode + ')' : '')), value: '&minus;' + money(order.discountCents) }] : []),
      { label: esc(copy.labels.shipping), value: money(order.shippingCents) },
      ...(order.taxCents > 0 ? [{ label: esc(copy.labels.tax), value: money(order.taxCents) }] : []),
      { label: esc(copy.labels.total), value: money(order.amountCents), strong: true }];
    body = emailSteps(stepLabels, 0) + emailPanel([...lines, ...totals], esc(copy.labels.summary));
    if (order.recipient) {
      const r = order.recipient;
      const address = [r.name, r.line1, r.line2, [r.city, r.province, r.postalCode].filter(Boolean).join(' ')].filter(Boolean).map(esc).join('<br>');
      body += emailPanel([{ label: address, value: '' }], esc(copy.labels.address));
    }
    notes.push(esc(copy.paid.receipt));
  } else if (email.kind === 'status') {
    const text = copy.status[email.status];
    subject = fill(text.subject, { number }); title = text.title; preheader = text.text;
    paragraphs.push(esc(text.text));
    if (email.status !== 'canceled') body = emailSteps(stepLabels, STEPS.indexOf(email.status));
    const rows: { label: string; value: string }[] = [];
    if (order.trackingNumber && (email.status === 'shipped' || email.status === 'delivered')) rows.push({ label: esc(copy.labels.tracking), value: esc(order.trackingNumber) });
    if (order.estimatedDelivery && email.status !== 'delivered' && email.status !== 'canceled') {
      const date = new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'long', timeZone: order.estimatedDelivery.length === 10 ? 'UTC' : ORDER_TIME_ZONE })
        .format(new Date(order.estimatedDelivery.length === 10 ? order.estimatedDelivery + 'T12:00:00Z' : order.estimatedDelivery));
      rows.push({ label: esc(copy.labels.estimate), value: esc(date) });
    }
    if (rows.length) body += emailPanel(rows);
    if (email.status === 'shipped' && order.trackingUrl) body += emailButton(esc(copy.status.shipped.track), esc(order.trackingUrl));
  } else {
    subject = fill(copy.refund.subject, { number }); title = copy.refund.title; preheader = copy.refund.preheader;
    paragraphs.push(esc(fill(copy.refund.text, { amount: formatPrice(email.amountCents, locale) })));
    body = emailPanel([{ label: esc(copy.labels.total), value: money(order.amountCents) },
      { label: esc(copy.labels.refunded), value: '&minus;' + money(email.refundedCents), strong: true }]);
  }

  // With a tracking button on top, the order link steps back to a second, outlined button.
  const tracked = email.kind === 'status' && email.status === 'shipped' && !!order.trackingUrl;
  const html = emailLayout({ ...base, preheader: esc(preheader), title: esc(title), paragraphs, body, button: { ...button, ghost: tracked }, notes });
  const text = [title, '', ...paragraphs.map(plain), '', ...(email.kind === 'status' && email.status === 'shipped' && order.trackingNumber
    ? [copy.labels.tracking + ': ' + order.trackingNumber, ...(order.trackingUrl ? [order.trackingUrl] : []), ''] : []),
  copy.viewOrder + ': ' + orderUrl, '', copy.footer.help, 'Imaginne Lab · ' + site].join('\n');
  return { subject, html, text };
}
