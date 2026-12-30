import { z } from '@/lib/zod';
import type { Locale } from '@/i18n/config';

// The studio's filaments (public.filaments, 20261230_filaments_models_50mb): buyers who ask for
// custom colours pick among the active ones. One row per filament, named in each language
// (French empty → English), so a choice means the same in every language.
export const MAX_FILAMENTS = 200;
export const MAX_FILAMENT_NAME = 60;
// The materials, in the order buyers see them (20261231_filament_material). The same shade can
// exist in more than one material.
export const FILAMENT_MATERIALS = ['PETG', 'MATTE', 'PLA'] as const;
export type FilamentMaterial = (typeof FILAMENT_MATERIALS)[number];
export const isFilamentMaterial = (value: unknown): value is FilamentMaterial => (FILAMENT_MATERIALS as readonly unknown[]).includes(value);
export type FilamentRow = { id: string; name_pt: string; name_en: string; name_fr: string; hex: string; material: FilamentMaterial; is_active: boolean; sort_order: number };
export type FilamentOption = { id: string; name: string; hex: string; material: FilamentMaterial };
export const filamentColumns = 'id,name_pt,name_en,name_fr,hex,material,is_active,sort_order' as const;
// A filament as the order names it: "Verde (PETG)".
export const filamentLabel = (filament: Pick<FilamentOption, 'name' | 'material'>) => filament.name + ' (' + filament.material + ')';

const name = z.string().trim().min(1).max(MAX_FILAMENT_NAME).regex(/^[^\x00-\x1f\x7f]+$/);
export const filamentSchema = z.strictObject({
  name_pt: name,
  name_en: name,
  name_fr: z.union([name, z.literal('')]).default(''),
  hex: z.string().regex(/^#[0-9a-f]{6}$/i).transform((value) => value.toUpperCase()),
  material: z.enum(FILAMENT_MATERIALS),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(9999).default(0),
});
export type FilamentInput = z.output<typeof filamentSchema>;
// The admin list of filaments: a page, a search, and optionally one material.
export const filamentListSchema = z.strictObject({
  offset: z.number().int().min(0).max(1_000_000).default(0),
  limit: z.number().int().min(1).max(120).default(20),
  search: z.string().max(200).default(''),
  material: z.enum(FILAMENT_MATERIALS).optional(),
});
export type FilamentListInput = z.input<typeof filamentListSchema>;

export const filamentName = (row: Pick<FilamentRow, 'name_pt' | 'name_en' | 'name_fr'>, locale: Locale) =>
  locale === 'pt' ? row.name_pt : locale === 'fr' ? row.name_fr || row.name_en : row.name_en;

// The active filaments grouped by material (PETG, MATTE, PLA), each group in its order, named in
// the language shown. Rows that do not look right are left out rather than shown.
export function filamentOptions(rows: unknown, locale: Locale): FilamentOption[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    const value = row as Partial<FilamentRow> | null;
    if (!value || typeof value.id !== 'string' || value.is_active === false || typeof value.hex !== 'string' || !/^#[0-9A-F]{6}$/.test(value.hex)
      || typeof value.name_pt !== 'string' || typeof value.name_en !== 'string' || !isFilamentMaterial(value.material)) return [];
    return [{ id: value.id, hex: value.hex, material: value.material, name: filamentName({ name_pt: value.name_pt, name_en: value.name_en, name_fr: value.name_fr ?? '' }, locale),
      group: FILAMENT_MATERIALS.indexOf(value.material), order: value.sort_order ?? 0 }];
  }).sort((a, b) => a.group - b.group || a.order - b.order).map(({ id, name, hex, material }) => ({ id, name, hex, material }));
}

// "Preto, Azul" for the chosen filaments, in the order chosen; null when one is not available.
export function chosenFilaments(ids: readonly string[], options: readonly FilamentOption[]): FilamentOption[] | null {
  const byId = new Map(options.map((option) => [option.id, option]));
  const chosen = ids.map((id) => byId.get(id));
  return chosen.every(Boolean) ? chosen as FilamentOption[] : null;
}
