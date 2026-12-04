'use server';

import { getCurrentUser } from '@/lib/dal';
import { getCartProducts } from '@/lib/products/queries';
import { prepareCheckoutCart } from '@/lib/checkout/cart';
import { quoteCartShipping } from './service';
import { shippingQuoteSchema, type ShippingQuoteResult } from './schema';

export async function quoteShipping(input: unknown): Promise<ShippingQuoteResult> {
  const parsed = shippingQuoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalidPostalCode' };
  try {
    if (!await getCurrentUser()) return { ok: false, error: 'signIn' };
    const { locale, lines, postalCode } = parsed.data;
    const result = await getCartProducts({ locale, ids: [...new Set(lines.map((line) => line.id))] });
    if (!result.ok || !prepareCheckoutCart(lines, result.products, locale).ok) return { ok: false, error: 'products' };
    return quoteCartShipping(lines, result.products, postalCode);
  } catch { return { ok: false, error: 'providerUnavailable' }; }
}
