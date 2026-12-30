import 'server-only';
import { cache } from 'react';

import { createClient } from '@/lib/supabase/server';
import { getAdmin, siteOpen } from '@/lib/dal';
import { SUPABASE_URL } from '@/lib/env';
import { formatPrice, imageUrl, localized, modelUrl, priceCents } from './format';
import { searchFilter, searchTerm } from '@/lib/search';
import { MAX_OFFSET, PAGE_SIZE, pageSchema, productIdSchema, cartProductsSchema } from './input';
import { isLocale, type Locale } from '@/i18n/config';
import { frenchColumns, specificationColumns, specificationFields, type SpecificationField } from './specifications';
import { productSpecificationsSchema } from './specifications-schema';
import { missingFrenchColumns, missingOptionColumns, missingProductSpecifications } from './schema-compatibility';
import { filamentColumns, filamentOptions, type FilamentOption } from './filaments';
import { baseColorColumns, optionColorColumns, optionColumnNames, optionColumns, photoTones, productOptions } from './options';
import { localizedProductColors, productColorOptions } from './colors';
import type { ProductDTO, CartProductDTO, ProductPage, PageResult, ProductResult, ProductsResult } from './types';

const fields = 'id,name_pt,name_en,description_pt,description_en,price_cad_cents,image_path,extra_image_paths,model_path,model_bytes,view_count' as const;
const frenchFields = 'name_fr,description_fr' as const;
const cartColumns = `stock_quantity,width_cm,height_cm,depth_cm,weight_g,${optionColumns},colors:cor(${optionColorColumns})` as const;
const columns = ['name_pt', 'name_en', 'description_pt', 'description_en'];
const frenchSearch = ['name_fr', 'description_fr'];
type PublicRow = {
  id: string; name_pt: string; name_en: string; name_fr?: string;
  description_pt: string; description_en: string; description_fr?: string;
  price_cad_cents: number | null; image_path: string; extra_image_paths: string[];
  model_path: string | null; model_bytes: number | null; view_count: number;
};
const validPath = (path: unknown): path is string =>
  typeof path === 'string' && path.length <= 200 && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(path) && !path.includes('..');

// The column list with or without the French columns. Typed as the full list: rows read without
// them simply lack the optional French values.
const pick = <const Full extends string>(french: boolean, full: Full, without: string) => (french ? full : without) as Full;

// Runs a read with the French columns and, on a database without them (20261212_product_french
// not applied yet), once more without: French pages then show the English text.
async function withFrench<Result extends { error: { code?: string; message?: string } | null }>(
  run: (french: boolean) => PromiseLike<Result>,
): Promise<Result> {
  const first = await run(true);
  return missingFrenchColumns(first.error) ? run(false) : first;
}

// The same for the French columns and those of 20261229_product_options together: each group
// missing from the database is left out, and the read runs again.
async function withOptional<Result extends { error: { code?: string; message?: string } | null }>(
  run: (french: boolean, options: boolean) => PromiseLike<Result>,
): Promise<Result> {
  let french = true, options = true;
  for (;;) {
    const result = await run(french, options);
    if (french && missingFrenchColumns(result.error)) french = false;
    else if (options && missingOptionColumns(result.error)) options = false;
    else return result;
  }
}
// A column list without the named columns (also inside an embedded "colors:cor(...)"), typed as
// the full list: rows read without them simply lack those optional values.
function without<const Full extends string>(full: Full, names: readonly string[]): Full {
  return names.reduce((list: string, name) => list.replace(new RegExp(`,${name}(?=[,)]|$)|(?<=\\()${name},`, 'g'), ''), full) as Full;
}
const optionalColumns = <const Full extends string>(full: Full, french: boolean, options: boolean) =>
  without(full, [...(french ? [] : frenchColumns.split(',')), ...(options ? [] : optionColumnNames)]);

// The product's photo paths, cover first, in the order the site shows them.
const photoPaths = (row: PublicRow) => Array.from(new Set([row.image_path,
  ...(Array.isArray(row.extra_image_paths) ? row.extra_image_paths.slice(0, 5).filter(validPath) : [])]));

function dto(row: PublicRow, locale: Locale, featured = false): ProductDTO | null {
  const name = localized(row, 'name', locale);
  const description = localized(row, 'description', locale);
  if (!productIdSchema.safeParse(row.id).success || !name.trim() || !description || !validPath(row.image_path)) return null;
  const photos = photoPaths(row).map((path) => imageUrl(SUPABASE_URL, path));
  const model = modelUrl(SUPABASE_URL, row.model_path);
  const cents = priceCents(row);
  return {
    id: row.id, name, description, price: cents === null ? null : formatPrice(cents, locale), priceCents: cents,
    photos, modelUrl: model || null,
    modelBytes: typeof row.model_bytes === 'number' && Number.isInteger(row.model_bytes) && row.model_bytes > 0 ? row.model_bytes : null,
    featured,
  };
}

// The active filaments, for products that accept custom colours. Before the filaments migration
// (or on any failure) there are none, and custom colours are simply not offered.
async function activeFilaments(supabase: Awaited<ReturnType<typeof createClient>>, locale: Locale): Promise<FilamentOption[]> {
  try {
    const { data, error } = await supabase.from('filaments').select(filamentColumns).eq('is_active', true)
      .order('material', { ascending: true }).order('sort_order', { ascending: true }).order('id', { ascending: true }).limit(200).abortSignal(AbortSignal.timeout(12_000));
    return error ? [] : filamentOptions(data, locale);
  } catch { return []; }
}
const withFilaments = (options: ReturnType<typeof productOptions>, filaments: FilamentOption[]) =>
  ({ ...options, customColors: options.customColors && filaments.length > 0, filaments: options.customColors ? filaments : [] });

// Request-local memoization shares the read between metadata and the page, without caching sessions.
export const getProduct = cache(async (locale: Locale, id: string): Promise<ProductResult> => {
  if (!isLocale(locale) || !productIdSchema.safeParse(id).success) return { ok: false };
  try {
    if (!(await catalogueAllowed())) return { ok: true, product: null };
    const supabase = await createClient();
    // Only verified administrators can preview inactive products. RLS remains authoritative.
    const admin = await getAdmin();
    const read = async <const Columns extends string>(selected: Columns) => {
      let query = supabase.from('products').select(selected).in('id', [id]);
      if (!admin) query = query.eq('is_active', true);
      return query.abortSignal(AbortSignal.timeout(12_000));
    };
    const full = await withOptional((french, options) => read(optionalColumns(
      `${fields},${frenchColumns},${specificationColumns},${optionColumns},colors:cor(${optionColorColumns})`, french, options)));
    const { data, error } = missingProductSpecifications(full.error) ? await read(`${fields},colors:cor(${baseColorColumns})`) : full;
    if (error || !data) return { ok: false };
    const row = data[0] ? { ...productSpecificationsSchema.parse({}), ...data[0] } : null;
    const product = row ? dto(row, locale) : null;
    if (!row || !product) return { ok: true, product: null };
    const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
    const options = productOptions(row);
    const filaments = options.customColors ? await activeFilaments(supabase, locale) : [];
    return { ok: true, product: {
      ...product,
      colors: localizedProductColors(row.colors, locale),
      ...withFilaments(options, filaments),
      photoTones: photoTones((row as { photo_colors?: unknown }).photo_colors, photoPaths(row)),
      specifications: Object.fromEntries(specificationFields.map((field) => [field, localized(row, field, locale)])) as Record<SpecificationField, string>,
      widthCm: positive(row.width_cm), heightCm: positive(row.height_cm), depthCm: positive(row.depth_cm),
      weightGrams: positive(row.weight_g),
      stockQuantity: typeof row.stock_quantity === 'number' && Number.isInteger(row.stock_quantity) && row.stock_quantity >= 0 ? row.stock_quantity : null,
    } };
  } catch { return { ok: false }; }
});

// A read-only, bounded lookup. Stored cart data supplies IDs only, never authoritative prices.
export async function getCartProducts(input: unknown): Promise<ProductsResult> {
  const parsed = cartProductsSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    if (!(await catalogueAllowed())) return { ok: true, products: [] };
    if (!parsed.data.ids.length) return { ok: true, products: [] };
    const supabase = await createClient();
    const { data, error } = await withOptional((french, options) => supabase.from('products')
      .select(optionalColumns(`${fields},${frenchFields},${cartColumns}`, french, options)).eq('is_active', true)
      .in('id', Array.from(new Set(parsed.data.ids))).abortSignal(AbortSignal.timeout(12_000)));
    if (error || !data) return { ok: false };
    const filaments = data.some((row) => productOptions(row).customColors) ? await activeFilaments(supabase, parsed.data.locale) : [];
    return { ok: true, products: data.flatMap((row): CartProductDTO[] => {
      const product = dto(row, parsed.data.locale);
      return product ? [{ ...product, colors: productColorOptions(row.colors), ...withFilaments(productOptions(row), filaments), stockQuantity: row.stock_quantity,
        widthCm: row.width_cm, heightCm: row.height_cm, depthCm: row.depth_cm, weightGrams: row.weight_g }] : [];
    }) };
  } catch { return { ok: false }; }
}

export async function catalogueAllowed(): Promise<boolean> {
  return siteOpen();
}

export async function getProductPage(input: unknown): Promise<PageResult> {
  const parsed = pageSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { locale, offset } = parsed.data;
  const term = searchTerm(parsed.data.term);
  const empty: ProductPage = { items: [], offset, hasMore: false, featuredId: null, term };
  try {
    // The same check applies to direct Action calls; the outer layout alone is insufficient.
    if (!(await catalogueAllowed())) return { ok: true, page: empty };
    const supabase = await createClient();
    let featured: ProductDTO | null = null;
    let featuredId = term ? null : parsed.data.featuredId ?? null;
    if (!term && offset === 0) {
      const { data, error } = await withFrench((french) => supabase.from('products').select(pick(french, `${fields},${frenchFields}`, fields)).eq('is_active', true)
        .gt('view_count', 0).order('view_count', { ascending: false }).order('id', { ascending: true })
        .limit(1).abortSignal(AbortSignal.timeout(12_000)).maybeSingle());
      if (error) return { ok: false };
      featured = data ? dto(data, locale, true) : null;
      featuredId = featured?.id ?? null;
    }
    // The highlighted product occupies one of the twelve initial positions, as in the legacy.
    const size = offset === 0 && featured ? PAGE_SIZE - 1 : PAGE_SIZE;
    const { data, error } = await withFrench((french) => {
      let query = supabase.from('products').select(pick(french, `${fields},${frenchFields}`, fields)).eq('is_active', true)
        .order('sort_order', { ascending: true }).order('created_at', { ascending: false }).order('id', { ascending: true });
      if (featuredId) query = query.neq('id', featuredId);
      const filter = searchFilter(term, french ? [...columns, ...frenchSearch] : columns);
      if (filter) query = query.or(filter.slice(1, -1));
      return query.range(offset, offset + size - 1).abortSignal(AbortSignal.timeout(12_000));
    });
    if (error || !data) return { ok: false };
    const items = data.map((row) => dto(row, locale)).filter((item): item is ProductDTO => item !== null);
    return { ok: true, page: {
      items: featured ? [featured, ...items] : items,
      offset: offset + data.length,
      hasMore: data.length === size && offset + data.length <= MAX_OFFSET,
      featuredId, term,
    } };
  } catch { return { ok: false }; }
}
