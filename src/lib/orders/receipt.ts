import PDFDocument from 'pdfkit';
import path from 'node:path';
import { openSync } from 'fontkit';
import type { OrderDetail } from './model';
import { ORDER_TIME_ZONE } from './model';
import { intlLocale, type Locale } from '@/i18n/config';
import type { OrderDictionary } from '@/i18n/order-dictionaries';
import { formatPrice } from '@/lib/products/format';

// Generate only from the authorized, immutable purchase snapshot, never the current catalogue.
export async function createReceiptPdf(order: OrderDetail, locale: Locale, copy: OrderDictionary['receipt']): Promise<Buffer> {
  if (!order.paymentConfirmed) throw new Error('Payment not confirmed');
  const font = openSync(path.join(process.cwd(), 'public/assets/fonts/outfit-variable.woff2'));
  if (!('getVariation' in font)) throw new Error('Receipt font unavailable');
  // PDFKit supports Fontkit objects; its type definitions only expose font paths.
  const regular = font.getVariation({ wght: 400 }) as unknown as string;
  const bold = font.getVariation({ wght: 600 }) as unknown as string;
  const doc = new PDFDocument({ size: 'LETTER', margin: 48, font: regular, info: { Title: copy.title + ' #' + order.number, Author: 'IMAGINNE WORKS' } });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const left = 48, right = 564, width = right - left;
  const text = (value: string, x: number, y: number, size = 10, textWidth = width, align: 'left' | 'right' | 'center' = 'left') => {
    doc.font(size >= 11 ? bold : regular).fontSize(size).fillColor('#222222').text(value, x, y, { width: textWidth, align, lineGap: 3 });
    return doc.y;
  };
  const line = (y: number) => doc.save().strokeColor('#dddddd').lineWidth(.5).moveTo(left, y).lineTo(right, y).stroke().restore();
  function header() {
    text('IMAGINNE WORKS', left, 48, 14, 255);
    const titleEnd = text(copy.title, 320, 48, 12, 244, 'right');
    text(copy.tagline, left, 72, 9, 255);
    text('#IMG-' + order.number, 320, Math.max(72, titleEnd + 3), 9, 244, 'right');
    line(105);
  }
  function room(y: number, height: number) {
    if (y + height <= 716) return y;
    doc.addPage(); header(); return 125;
  }
  header();
  const language = intlLocale[locale];
  const date = new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: ORDER_TIME_ZONE }).format(new Date(order.createdAt));
  text(copy.date, left, 124, 8, 245);
  text(copy.paymentStatus, 320, 124, 8, 244);
  const firstEnd = Math.max(text(date, left, 140, 10, 245), text(copy.paid, 320, 140, 10, 244));
  text(copy.customer, left, firstEnd + 13, 8, 245);
  text(copy.paymentMethod, 320, firstEnd + 13, 8, 244);
  const method = order.paymentMethod === 'card' ? copy.card : order.paymentMethod === 'link' ? 'Link' : order.paymentMethod === 'paypal' ? 'PayPal' : copy.unknown;
  let y = Math.max(text(order.customerName || copy.unknown, left, firstEnd + 29, 10, 245), text(method, 320, firstEnd + 29, 10, 244)) + 18;
  line(y); y += 22;
  for (const item of order.items) {
    doc.font(bold).fontSize(11);
    const height = doc.heightOfString(item.name, { width: 355, lineGap: 3 }) + 40;
    y = room(y, height);
    const nameEnd = text(item.name, left, y, 11, 355);
    const amountEnd = text(formatPrice(item.amountCents, locale), 418, y, 10, 146, 'right');
    y = Math.max(nameEnd, amountEnd) + 5;
    y = text(copy.quantity + ': ' + item.quantity, left, y, 9, 355) + 18;
    line(y); y += 16;
  }
  const totals: [string, number][] = [[copy.subtotal, order.subtotalCents],
    ...(order.discountCents > 0 ? [[order.couponCode ? copy.discount + ' (' + order.couponCode + ')' : copy.discount, -order.discountCents] as [string, number]] : []),
    [copy.shipping, order.shippingCents]];
  // Preserve historical amounts if an earlier test purchase collected tax.
  if (order.taxCents > 0) totals.push([copy.tax, order.taxCents]);
  y = room(y, totals.length * 28 + 130);
  for (const [label, amount] of totals) {
    text(label, left, y, 10, 300); text(amount < 0 ? '-' + formatPrice(-amount, locale) : formatPrice(amount, locale), 364, y, 10, 200, 'right'); y += 28;
  }
  line(y + 2); y += 22;
  text(copy.total, left, y, 12, 255); text(formatPrice(order.amountCents, locale), 320, y, 16, 244, 'right');
  y += 42;
  if (order.refundedCents > 0) {
    text(copy.refunded, left, y, 10, 300); text('-' + formatPrice(order.refundedCents, locale), 364, y, 10, 200, 'right'); y += 28;
  }
  text(copy.thanks, left, y, 9, width, 'center');
  doc.end();
  return completed;
}
