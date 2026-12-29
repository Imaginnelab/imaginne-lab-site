import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import en from '../../../messages/emails/en.json';
import pt from '../../../messages/emails/pt.json';
import fr from '../../../messages/emails/fr.json';
import type { OrderDetail } from '@/lib/orders/model';
import { renderOrderEmail, type OrderEmailKind } from './order-templates';

const copies = { en, pt, fr };
const order: OrderDetail = {
  id: 'cs_test_a1B2c3D4e5F6g7H8i9J0', number: 'F6G7H8I9J0', createdAt: '2026-12-13T15:00:00.000Z', status: 'confirmed', amountCents: 8950,
  preview: 'Luminária Lua', quantity: 2, image: null, estimatedDelivery: '2026-12-22',
  paymentConfirmed: true, customerName: 'Ana Souza', paymentMethod: 'card',
  items: [{ name: 'Luminária Lua <Edição> & cia', quantity: 1, amountCents: 5500, image: null, productId: null, photos: [] },
    { name: 'Vaso Geométrico', quantity: 2, amountCents: 2450, image: null, productId: null, photos: [] }],
  subtotalCents: 7950, shippingCents: 1000, taxCents: 0, refundedCents: 0, discountCents: 0, couponCode: null,
  recipient: { name: 'Ana Souza', line1: '123 Main St', line2: 'Apt 4', city: 'Vancouver', province: 'BC', postalCode: 'V6B 1A1', country: 'CA' },
  trackingNumber: '1234567890123456', trackingUrl: 'https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=1234567890123456',
  revision: 3, timeline: {},
};
const kinds: [string, OrderEmailKind][] = [
  ['paid', { kind: 'paid' }], ['in_production', { kind: 'status', status: 'in_production' }], ['packing', { kind: 'status', status: 'packing' }],
  ['shipped', { kind: 'status', status: 'shipped' }], ['delivered', { kind: 'status', status: 'delivered' }], ['canceled', { kind: 'status', status: 'canceled' }],
  ['refund', { kind: 'refund', amountCents: 2450, refundedCents: 2450 }],
];

describe('order e-mails', () => {
  test.each(kinds)('%s renders in every language, links to the order and escapes order data', (_, kind) => {
    for (const [locale, copy] of Object.entries(copies) as [keyof typeof copies, typeof en][]) {
      const mail = renderOrderEmail(kind, order, locale, copy, 'https://www.imaginnelab.com');
      expect(mail.subject).toContain('F6G7H8I9J0');
      expect(mail.html).toContain('https://www.imaginnelab.com/assets/img/email-mascot.png');
      expect(mail.html).toContain('href="https://www.imaginnelab.com' + (locale === 'en' ? '' : '/' + locale) + '/orders/cs_test_a1B2c3D4e5F6g7H8i9J0/"');
      expect(mail.html).not.toContain('<Edição>');
      expect(mail.text).toContain('/orders/cs_test_a1B2c3D4e5F6g7H8i9J0/');
      expect(mail.text).not.toMatch(/<[a-z]/i);
      if (process.env.EMAIL_PREVIEW_DIR) writeFileSync(path.join(process.env.EMAIL_PREVIEW_DIR, `order-${_}-${locale}.html`), mail.html);
    }
  });

  test('the paid e-mail lists the items and totals, escaped', () => {
    const mail = renderOrderEmail({ kind: 'paid' }, order, 'pt', pt, 'https://www.imaginnelab.com');
    expect(mail.subject).toBe('Recebemos seu pedido #F6G7H8I9J0');
    expect(mail.html).toContain('Luminária Lua &lt;Edição&gt; &amp; cia');
    expect(mail.html).toContain('Vaso Geométrico &times; 2');
    expect(mail.html).toContain('Olá Ana, seu pagamento');
    expect(mail.html).toContain('V6B 1A1');
  });

  test('the shipped e-mail carries the tracking number and the Canada Post link', () => {
    const mail = renderOrderEmail({ kind: 'status', status: 'shipped' }, order, 'en', en, 'https://www.imaginnelab.com');
    expect(mail.html).toContain('1234567890123456');
    expect(mail.html).toContain('href="https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=1234567890123456"');
    expect(mail.text).toContain('Tracking number: 1234567890123456');
  });

  test('a cancellation shows no progress steps', () => {
    const mail = renderOrderEmail({ kind: 'status', status: 'canceled' }, order, 'fr', fr, 'https://www.imaginnelab.com');
    expect(mail.html).not.toContain(fr.steps.shipped);
  });

  test('every language has the same keys', () => {
    const keys = (value: unknown, prefix = ''): string[] => value && typeof value === 'object'
      ? Object.entries(value).flatMap(([key, item]) => keys(item, prefix + key + '.')) : [prefix];
    expect(keys(pt).sort()).toEqual(keys(en).sort());
    expect(keys(fr).sort()).toEqual(keys(en).sort());
  });
});
