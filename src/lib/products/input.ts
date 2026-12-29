import { z } from '@/lib/zod';
import { locales } from '@/i18n/config';

export const MAX_OFFSET = 100_000;
export const PAGE_SIZE = 12;
export const pageSchema = z.object({
  locale: z.enum(locales),
  term: z.string().max(60).default(''),
  offset: z.number().int().min(0).max(MAX_OFFSET).default(0),
  featuredId: z.string().uuid().nullable().optional(),
}).strict();
export const productIdSchema = z.string().uuid();

export const MAX_CART_ITEMS = 50;
export const MAX_CART_QUANTITY = 99;
// Custom colours: up to four of the studio's filaments (public.filaments), chosen by the buyer for a
// product that accepts them, and an optional note on how to use them ("base blue, lid pink").
export const MAX_CUSTOM_FILAMENTS = 4;
export const MAX_CUSTOM_NOTE = 200;
export const customFilamentsSchema = z.array(productIdSchema).min(1).max(MAX_CUSTOM_FILAMENTS)
  .refine((ids) => new Set(ids).size === ids.length);
export const customNoteSchema = z.string().trim().min(1).max(MAX_CUSTOM_NOTE).regex(/^[^\x00-\x08\x0b-\x1f\x7f]+$/);
// Photos the buyer sends for a product made from them: "<buyer id>/<upload ticket>.<ext>" in the
// private order-photos bucket (see 20261229_product_options).
export const MAX_ORDER_PHOTOS = 4;
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const ORDER_PHOTO_PATH = new RegExp(`^${uuid}/${uuid}\\.(jpg|png|webp)$`);
export const orderPhotoPathSchema = z.string().regex(ORDER_PHOTO_PATH);
export const cartLineSchema = z.object({
  id: productIdSchema,
  quantity: z.number().int().min(1).max(MAX_CART_QUANTITY),
  colorId: productIdSchema.nullable().optional(),
  filaments: customFilamentsSchema.optional(),
  note: customNoteSchema.optional(),
  photos: z.array(orderPhotoPathSchema).max(MAX_ORDER_PHOTOS).refine((paths) => new Set(paths).size === paths.length).optional(),
}).strict()
  // Either a colour of the list or filaments of the buyer's choice, never both; a note only with filaments.
  .refine((line) => !(line.colorId && line.filaments) && !(line.note && !line.filaments));
// One line per product, colour, or set of filaments and note. The photos belong to the line.
export type CartLineIdentity = { id: string; colorId?: string | null; filaments?: readonly string[] | null; note?: string | null };
export const cartLineKey = (line: CartLineIdentity) =>
  line.id + ':' + (line.colorId ?? '') + (line.filaments?.length ? ':' + line.filaments.join('+') + ':' + (line.note ?? '').toLowerCase() : '');
export const cartSchema = z.array(cartLineSchema).max(MAX_CART_ITEMS)
  .refine((lines) => new Set(lines.map(cartLineKey)).size === lines.length);
export const cartProductsSchema = z.object({
  locale: z.enum(locales),
  ids: z.array(productIdSchema).max(MAX_CART_ITEMS),
}).strict();
