import type { Locale } from '@/i18n/config';
import type { CartLine } from '@/lib/cart/state';
import { cartColor } from '@/lib/cart/color';
import { chosenFilaments, filamentLabel, type FilamentOption } from '@/lib/products/filaments';
import type { CartProductDTO } from '@/lib/products/types';
import { MAX_CHECKOUT_CENTS, type CheckoutError } from './schema';

export type CheckoutLine = CartLine & { name: string; colorName: string | null; unitAmount: number; photo: string; customerPhotos: string[];
  customFilaments: FilamentOption[] };
type PreparedCart = { ok: true; lines: CheckoutLine[]; subtotalCents: number } | { ok: false; error: CheckoutError };
// How the order (Stripe, receipts, e-mails) names the filaments the buyer picked, and their note.
export const customColorsLabel = { en: 'Custom colours', pt: 'Cores personalizadas', fr: 'Couleurs personnalisées' } as const;
export const customNoteLabel = { en: 'Note', pt: 'Observação', fr: 'Remarque' } as const;
export const customColorName = (names: readonly string[], note: string | null | undefined, locale: Locale) =>
  customColorsLabel[locale] + ': ' + names.join(', ') + (note ? ' (' + customNoteLabel[locale] + ': ' + note + ')' : '');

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
    // The studio's active filaments only where the product accepts them; otherwise one of its colours.
    const custom = line.filaments?.length ? chosenFilaments(line.filaments, product.customColors ? product.filaments : []) : null;
    if (line.filaments?.length && (!custom || line.colorId)) return { ok: false, error: 'colorUnavailable' };
    if (!custom && line.note) return { ok: false, error: 'invalid' };
    const color = custom ? null : cartColor(product.colors, line.colorId, locale);
    if (!custom && ((line.colorId && !color) || (!line.colorId && product.colors.length))) return { ok: false, error: 'colorUnavailable' };
    if (product.stockQuantity !== null && (!Number.isInteger(product.stockQuantity) || product.stockQuantity < quantities.get(line.id)!)) {
      return { ok: false, error: 'stock' };
    }
    // A piece made from the buyer's photo needs at least one. Other products ignore stray photos.
    const customerPhotos = product.customerPhoto ? line.photos ?? [] : [];
    if (product.customerPhoto && !customerPhotos.length) return { ok: false, error: 'photosRequired' };
    subtotalCents += product.priceCents * line.quantity;
    prepared.push({ ...line, name: product.name, unitAmount: product.priceCents, photo: product.photos[0], customerPhotos,
      customFilaments: custom ?? [],
      colorName: custom ? customColorName(custom.map(filamentLabel), line.note, locale) : color?.name ?? null });
  }
  return subtotalCents > MAX_CHECKOUT_CENTS ? { ok: false, error: 'invalid' } : { ok: true, lines: prepared, subtotalCents };
}
