'use server';

import { getCurrentUser, siteOpen } from '@/lib/dal';
import { getCartProducts } from '@/lib/products/queries';
import { prepareCheckoutCart } from '@/lib/checkout/cart';
import { quoteCartShipping } from './service';
import { shippingQuoteSchema, type ShippingQuoteResult } from './schema';
import { takeActionSlot } from '@/lib/rate-limit';

export async function quoteShipping(input: unknown): Promise<ShippingQuoteResult> {
  const parsed = shippingQuoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalidPostalCode' };
  try {
    if (!await getCurrentUser()) return { ok: false, error: 'signIn' };
    if (!(await siteOpen())) return { ok: false, error: 'providerUnavailable' };
    // Every quote calls Canada Post: a per-account limit protects the carrier quota.
    if (!(await takeActionSlot('shipping_quote'))) return { ok: false, error: 'providerUnavailable' };
    const { locale, lines, postalCode } = parsed.data;
    const result = await getCartProducts({ locale, ids: [...new Set(lines.map((line) => line.id))] });
    if (!result.ok || !prepareCheckoutCart(lines, result.products, locale).ok) return { ok: false, error: 'products' };
    return quoteCartShipping(lines, result.products, postalCode);
  } catch { return { ok: false, error: 'providerUnavailable' }; }
}
