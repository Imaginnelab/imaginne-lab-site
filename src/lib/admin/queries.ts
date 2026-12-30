import 'server-only';
import { getAdmin } from '@/lib/dal';
import { searchFilter } from '@/lib/search';
import { createClient } from '@/lib/supabase/server';
import { type ListInput, listSchema } from './schemas';
import { frenchColumns, specificationColumns } from '@/lib/products/specifications';
import { productSpecificationsSchema } from '@/lib/products/specifications-schema';
import { missingFrenchColumns, missingOptionColumns, missingProductSpecifications } from '@/lib/products/schema-compatibility';
import { optionColumns } from '@/lib/products/options';
import type { Json } from '@/types/database';
import { orderedLocalizedProductColors } from '@/lib/products/colors';
import { filamentColumns, filamentListSchema, type FilamentListInput } from '@/lib/products/filaments';

// Reads for the admin pages. Each one checks the caller next to the data (the layout's check
// is a convenience, not the protection) and names its columns, so nothing extra comes along.

const LEGACY_PRODUCT_COLUMNS = 'id, name_pt, name_en, description_pt, description_en, price_cad_cents, image_path, extra_image_paths, model_path, model_bytes, is_active, sort_order, view_count' as const;
const PRODUCT_COLUMNS = `${LEGACY_PRODUCT_COLUMNS},${frenchColumns},${specificationColumns},${optionColumns},colors:cor(name,hex,extra_hexes,locale,sort_order)` as const;
// Before 20261229_product_options: same list without the buying options and colour tones (they read as off).
const WITHOUT_OPTIONS = `${LEGACY_PRODUCT_COLUMNS},${frenchColumns},${specificationColumns},colors:cor(name,hex,locale,sort_order)` as const;
// Before 20261212_product_french: same list without the French columns (they read as empty).
const WITHOUT_FRENCH = `${LEGACY_PRODUCT_COLUMNS},${specificationColumns},colors:cor(name,hex,locale,sort_order)` as const;
const COUPON_COLUMNS = 'id, code, discount_type, percent_off, amount_off_cad_cents, starts_at, expires_at, max_uses, used_count, is_active';

export type AdminPage<Row> = { rows: Row[]; total: number };

// supabase-js adds the outer parentheses of an "or" filter itself.
const orFilter = (term: string, columns: string[]) => searchFilter(term, columns).slice(1, -1);

// One page of products in the stable order of the lists (id breaks every tie), with the total
// that matches the search. Null when the caller is not an administrator or the read fails.
export async function listProducts(input: ListInput = {}) {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success || !(await getAdmin())) return null;
  const { offset, limit, search } = parsed.data;
  const supabase = await createClient();
  const filter = orFilter(search, ['name_pt', 'name_en']);
  const read = async <const Columns extends string>(selected: Columns) => {
    const query = supabase.from('products').select(selected, { count: 'exact' });
    return (filter ? query.or(filter) : query)
      .order('sort_order', { ascending: true }).order('created_at', { ascending: false }).order('id', { ascending: true })
      .range(offset, offset + limit - 1);
  };
  let full = await read(PRODUCT_COLUMNS);
  if (missingOptionColumns(full.error)) full = await read(WITHOUT_OPTIONS as typeof PRODUCT_COLUMNS);
  if (missingFrenchColumns(full.error)) full = await read(WITHOUT_FRENCH as typeof PRODUCT_COLUMNS);
  const { data, count, error } = missingProductSpecifications(full.error) ? await read(LEGACY_PRODUCT_COLUMNS) : full;
  if (error) return null;
  const defaults = productSpecificationsSchema.parse({});
  return { rows: (data ?? []).map((row) => ({ name_fr: '', description_fr: '', customer_photo: false, custom_colors: false, photo_colors: {} as Json, ...defaults, ...row, colors: orderedLocalizedProductColors('colors' in row ? row.colors : []) })), total: count ?? 0 };
}

export async function listCoupons(input: ListInput = {}) {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success || !(await getAdmin())) return null;
  const { offset, limit, search } = parsed.data;
  const supabase = await createClient();
  const filter = orFilter(search, ['code']);
  const query = supabase.from('coupons').select(COUPON_COLUMNS, { count: 'exact' });
  const { data, count, error } = await (filter ? query.or(filter) : query)
    .order('created_at', { ascending: false }).order('id', { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) return null;
  return { rows: data ?? [], total: count ?? 0 };
}

// The studio's filaments (active or not) grouped by material, then in their order, optionally
// only one material.
export async function listFilaments(input: FilamentListInput = {}) {
  const parsed = filamentListSchema.safeParse(input);
  if (!parsed.success || !(await getAdmin())) return null;
  const { offset, limit, search, material } = parsed.data;
  const supabase = await createClient();
  const filter = orFilter(search, ['name_pt', 'name_en', 'name_fr']);
  const all = supabase.from('filaments').select(filamentColumns, { count: 'exact' });
  const query = material ? all.eq('material', material) : all;
  const { data, count, error } = await (filter ? query.or(filter) : query)
    .order('material', { ascending: true }).order('sort_order', { ascending: true }).order('name_pt', { ascending: true }).order('id', { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) return null;
  return { rows: data ?? [], total: count ?? 0 };
}

export type AdminProduct = NonNullable<Awaited<ReturnType<typeof listProducts>>>['rows'][number];
export type AdminCoupon = NonNullable<Awaited<ReturnType<typeof listCoupons>>>['rows'][number];
export type AdminFilament = NonNullable<Awaited<ReturnType<typeof listFilaments>>>['rows'][number];

// The active product with the most views (it gets the star), or null when nothing was viewed.
export async function mostViewedProductId(): Promise<string | null> {
  if (!(await getAdmin())) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from('products').select('id').eq('is_active', true).gt('view_count', 0)
    .order('view_count', { ascending: false }).order('id', { ascending: true }).limit(1);
  return error || !data?.length ? null : data[0].id;
}

// The maintenance switch as the admin page shows it; null when it cannot be read.
export async function maintenanceState(): Promise<boolean | null> {
  if (!(await getAdmin())) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from('site_settings').select('maintenance_mode').eq('id', true).maybeSingle();
  return error || !data ? null : data.maintenance_mode;
}
