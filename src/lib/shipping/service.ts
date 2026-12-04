import 'server-only';
import type { CartLine } from '@/lib/cart/state';
import type { CartProductDTO } from '@/lib/products/types';
import { canadaPostSettings } from './config';
import { estimateParcel } from './parcel';
import { getCanadaPostRates } from './canada-post';
import type { ShippingQuoteResult } from './schema';

// Both the preview and payment creation use current catalogue measurements.
export async function quoteCartShipping(lines: CartLine[], products: CartProductDTO[], postalCode: string): Promise<ShippingQuoteResult> {
  const settings = canadaPostSettings();
  if (!settings) return { ok: false, error: 'configuration' };
  const packed = estimateParcel(lines, products, settings.paddingCm, settings.packagingGrams);
  if (!packed.ok) return packed;
  try {
    const rates = await getCanadaPostRates(settings, postalCode, packed.parcel);
    return rates.length ? { ok: true, rates, parcel: packed.parcel } : { ok: false, error: 'noServices' };
  } catch { return { ok: false, error: 'providerUnavailable' }; }
}
