import type { Locale } from '@/i18n/config';
import { toneKey, type ProductColorOption } from '@/lib/products/colors';

// Resolve only rows returned for this product. Storage supplies an ID, never a colour name.
export function cartColor(colors: ProductColorOption[], colorId: string | null | undefined, locale: Locale): ProductColorOption | null {
  const selected = colors.find((color) => color.id === colorId);
  if (!selected) return null;
  // The same tones in the visitor's language (a colour is saved once per language).
  const key = toneKey(selected);
  return key ? colors.find((color) => color.locale === locale && toneKey(color) === key) ?? selected : selected;
}
