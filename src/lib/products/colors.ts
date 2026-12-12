import { z } from '@/lib/zod';
import type { Locale } from '@/i18n/config';

export const MAX_PRODUCT_COLORS = 20;
export const MAX_COLOR_NAME = 120;
export const productColorSchema = z.strictObject({
  name: z.string().trim().min(1).max(MAX_COLOR_NAME).regex(/^[^\x00-\x1f\x7f]+$/),
  hex: z.string().regex(/^#[0-9a-f]{6}$/i).transform((value) => value.toUpperCase()).nullable(),
});
export type ProductColor = z.output<typeof productColorSchema>;
const localizedColorSchema = productColorSchema.extend({ locale: z.enum(['pt', 'en', 'fr']) });
export type LocalizedProductColor = z.output<typeof localizedColorSchema>;
export type ProductColorOption = LocalizedProductColor & { id: string };
export const productColorsSchema = z.array(localizedColorSchema).max(MAX_PRODUCT_COLORS * 3).superRefine((colors, context) => {
  const seen = new Set<string>(), counts = { pt: 0, en: 0, fr: 0 };
  colors.forEach((color, index) => {
    const key = color.locale + ':' + color.name.toLowerCase();
    if (seen.has(key) || ++counts[color.locale] > MAX_PRODUCT_COLORS) context.addIssue({ code: 'custom', path: [index, 'name'], message: 'Duplicate colour or language limit exceeded' });
    seen.add(key);
  });
});

// PostgREST returns child rows without a guaranteed order unless requested explicitly.
// Rows of the retired Spanish list stay in the database until the product is saved again.
const supported = (rows: unknown) => Array.isArray(rows) ? rows.filter((row) => (row as { locale?: unknown } | null)?.locale !== 'es') : rows;

export function orderedLocalizedProductColors(rows: unknown = []): LocalizedProductColor[] {
  rows = supported(rows);
  const parsed = z.array(z.object({ ...localizedColorSchema.shape, sort_order: z.number().int() })).safeParse(rows);
  if (!parsed.success) return [];
  return parsed.data.sort((a, b) => a.locale.localeCompare(b.locale) || a.sort_order - b.sort_order)
    .map(({ name, hex, locale }) => ({ name, hex, locale }));
}

// As with basic optional translations, a missing list falls back as a whole: French to English,
// then everything to Portuguese.
export function productColorOptions(rows: unknown = []): ProductColorOption[] {
  rows = supported(rows);
  const parsed = z.array(z.object({ ...localizedColorSchema.shape, id: z.uuid(), sort_order: z.number().int() })).safeParse(rows);
  if (!parsed.success) return [];
  return parsed.data.sort((a, b) => a.locale.localeCompare(b.locale) || a.sort_order - b.sort_order)
    .map(({ id, name, hex, locale }) => ({ id, name, hex, locale }));
}

export function localizedProductColors(rows: unknown, locale: Locale): ProductColorOption[] {
  const all = productColorOptions(rows);
  const of = (code: string) => all.filter((color) => color.locale === code);
  const selected = of(locale);
  if (selected.length) return selected;
  const english = locale === 'fr' ? of('en') : [];
  return english.length ? english : of('pt');
}
