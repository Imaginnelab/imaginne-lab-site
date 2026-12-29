import type { Locale } from '@/i18n/config';
import type { CartLine } from '@/lib/cart/state';
import { cartColor } from '@/lib/cart/color';
import type { CartProductDTO } from '@/lib/products/types';
import { MAX_CHECKOUT_CENTS, type CheckoutError } from './schema';

export type CheckoutLine = CartLine & { name: string; colorName: string | null; unitAmount: number; photo: string; customerPhotos: string[] };
type PreparedCart = { ok: true; lines: CheckoutLine[]; subtotalCents: number } | { ok: false; error: CheckoutError };
// How the order (Stripe, receipts, e-mails) names colours the buyer described.
export const customColorsLabel = { en: 'Custom colours', pt: 'Cores personalizadas', fr: 'Couleurs personnalisées' } as const;

// The database supplies every amount and option. The browser supplies only IDs and quantities.
// Stock belongs to a product, so quantities in different colours must be added together.
export function prepareCheckoutCart(lines: CartLine[], products: CartProductDTO[], locale: Locale): PreparedCart {
  if (!lines.length) return { ok: false, error: 'invalid' };
  const byId = new Map(products.map((product) => [product.id, product]));
  const quantities = new Map<string, number>();
  for (const line of lines) quantities.set(line.id, (quantities.get(line.id) ?? 0) + line.quantity);
  const prepared: CheckoutLine[] = [];
  let subtotalCents = 0;
  for (const line of lines) {
    const product = byId.get(line.id);
    if (!product || product.priceCents === null || !Number.isSafeInteger(product.priceCents) || product.priceCents < 1) {
      return { ok: false, error: 'productUnavailable' };
    }
    // Colours of the buyer's own only where the product accepts them; otherwise one of its colours.
    if (line.custom && (!product.customColors || line.colorId)) return { ok: false, error: 'colorUnavailable' };
    const color = line.custom ? null : cartColor(product.colors, line.colorId, locale);
    if (!line.custom && ((line.colorId && !color) || (!line.colorId && product.colors.length))) return { ok: false, error: 'colorUnavailable' };
    if (product.stockQuantity !== null && (!Number.isInteger(product.stockQuantity) || product.stockQuantity < quantities.get(line.id)!)) {
      return { ok: false, error: 'stock' };
    }
    // A piece made from the buyer's photo needs at least one. Other products ignore stray photos.
    const customerPhotos = product.customerPhoto ? line.photos ?? [] : [];
    if (product.customerPhoto && !customerPhotos.length) return { ok: false, error: 'photosRequired' };
    subtotalCents += product.priceCents * line.quantity;
    prepared.push({ ...line, name: product.name, unitAmount: product.priceCents, photo: product.photos[0], customerPhotos,
      colorName: line.custom ? customColorsLabel[locale] + ': ' + line.custom : color?.name ?? null });
  }
  return subtotalCents > MAX_CHECKOUT_CENTS ? { ok: false, error: 'invalid' } : { ok: true, lines: prepared, subtotalCents };
}
