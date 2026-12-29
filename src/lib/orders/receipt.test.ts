import { expect, test } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { createReceiptPdf } from './receipt';
import type { OrderDetail } from './model';
import en from '../../../messages/orders/en.json';
import pt from '../../../messages/orders/pt.json';
import fr from '../../../messages/orders/fr.json';

const order: OrderDetail = {
  id: 'cs_test_receipt', number: 'RECEIPT001', createdAt: '2026-11-23T15:00:00.000Z', status: 'confirmed', paymentConfirmed: true,
  customerName: 'João Álvarez', paymentMethod: 'card', amountCents: 4989, subtotalCents: 4989, shippingCents: 0, taxCents: 0, refundedCents: 0, discountCents: 0, couponCode: null,
  items: [{ name: 'Personalized LED Photo Frame · Mocha Brown', quantity: 1, amountCents: 4989, image: null, productId: null, photos: [] }],
  preview: '', quantity: 1, image: null, estimatedDelivery: null, recipient: null, trackingNumber: '', trackingUrl: null, revision: 0, timeline: {},
};

async function read(pdf: Buffer) {
  const task = getDocument({ data: new Uint8Array(pdf), useSystemFonts: true });
  const document = await task.promise;
  const pages: string[] = [];
  for (let index = 1; index <= document.numPages; index++) {
    const page = await document.getPage(index);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => 'str' in item ? item.str : '').join(' '));
  }
  await task.destroy();
  return pages;
}

test('downloadable receipts preserve purchase data, accents, totals and translations without zero tax rows', async () => {
  for (const [locale, copy] of [['en', en], ['pt', pt], ['fr', fr]] as const) {
    const pdf = await createReceiptPdf(order, locale, copy.receipt);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const pages = await read(pdf);
    expect(pages).toHaveLength(1);
    for (const value of ['IMAGINNE WORKS', 'João Álvarez', order.items[0].name, copy.receipt.paid, copy.receipt.card, copy.receipt.total]) expect(pages[0]).toContain(value);
    expect(pages[0]).not.toContain(copy.receipt.tax);
    await mkdir('test-results/receipts', { recursive: true });
    await writeFile('test-results/receipts/' + locale + '.pdf', pdf);
  }
});

test('long receipts paginate without losing items, and keep historic taxes and totals', async () => {
  const items = Array.from({ length: 50 }, (_, i) => ({ ...order.items[0], name: 'Product ' + i + ' - ' + 'Personalized keepsake '.repeat(8) }));
  const pdf = await createReceiptPdf({ ...order, items, taxCents: 100, paymentMethod: null }, 'en', en.receipt);
  const pages = await read(pdf);
  expect(pages.length).toBeGreaterThan(1);
  const text = pages.join(' ');
  for (let index = 0; index < items.length; index++) expect(text).toContain('Product ' + index + ' -');
  expect(text).toContain(en.receipt.tax); expect(text).toContain(en.receipt.unknown);
  expect(pages.at(-1)).toContain(en.receipt.total);
  await writeFile('test-results/receipts/multipage.pdf', pdf);
});

test('an unpaid order cannot be rendered as a paid receipt', async () => {
  await expect(createReceiptPdf({ ...order, paymentConfirmed: false }, 'en', en.receipt)).rejects.toThrow('Payment not confirmed');
});

test('a refunded order shows the refunded amount on the receipt, an unrefunded one does not', async () => {
  const refunded = (await read(await createReceiptPdf({ ...order, refundedCents: 1500 }, 'en', en.receipt))).join(' ');
  expect(refunded).toContain(en.receipt.refunded);
  expect(refunded).toContain('15.00');
  const plain = (await read(await createReceiptPdf(order, 'en', en.receipt))).join(' ');
  expect(plain).not.toContain(en.receipt.refunded);
});
