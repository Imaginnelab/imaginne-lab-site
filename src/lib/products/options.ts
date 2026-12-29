import { TONE_KEY } from './colors';

// Added by 20261229_product_options. Read separately (like the French columns) so the site keeps
// working, without these options, on a database that has not received that migration yet.
export const optionColumns = 'customer_photo,custom_colors,photo_colors' as const;
export const optionColorColumns = 'id,name,hex,extra_hexes,locale,sort_order' as const;
export const baseColorColumns = 'id,name,hex,locale,sort_order' as const;
// Every column the migration adds, as the database names them in "column ... does not exist".
export const optionColumnNames = ['customer_photo', 'custom_colors', 'photo_colors', 'extra_hexes'] as const;

export type ProductOptions = { customerPhoto: boolean; customColors: boolean };
export const productOptions = (row: unknown): ProductOptions => {
  const value = (row ?? {}) as { customer_photo?: unknown; custom_colors?: unknown };
  return { customerPhoto: value.customer_photo === true, customColors: value.custom_colors === true };
};

// The colours each photo shows, in the order of `paths`: a list of tone sets ("#0000FF+#FFFFFF"),
// empty when the photo shows every colour. Anything malformed counts as "every colour".
export function photoTones(links: unknown, paths: string[]): string[][] {
  const map = links && typeof links === 'object' && !Array.isArray(links) ? links as Record<string, unknown> : {};
  return paths.map((path) => {
    const tones = Object.hasOwn(map, path) ? map[path] : null;
    return Array.isArray(tones) ? [...new Set(tones.filter((tone): tone is string => typeof tone === 'string' && TONE_KEY.test(tone)))].slice(0, 20) : [];
  });
}

// The photos to show for a chosen colour: those linked to it, or all of them when none is.
export function photosForTone<Photo>(photos: Photo[], tones: string[][], key: string | null): Photo[] {
  if (!key) return photos;
  const linked = photos.filter((_, index) => tones[index]?.includes(key));
  return linked.length ? linked : photos;
}
