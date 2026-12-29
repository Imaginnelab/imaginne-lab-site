import { cartLineKey, cartSchema, customFilamentsSchema, customNoteSchema, MAX_CART_ITEMS, MAX_CART_QUANTITY, MAX_ORDER_PHOTOS, orderPhotoPathSchema, productIdSchema } from '@/lib/products/input';

// filaments/note: custom colours, chosen among the studio's filaments (instead of colorId), with an
// optional note. photos: the photos the buyer sent for a product made from their own photo.
export type CartLine = { id: string; quantity: number; colorId?: string | null; filaments?: string[]; note?: string; photos?: string[] };
export type CartLineRef = Pick<CartLine, 'id' | 'colorId' | 'filaments' | 'note'>;
export type CustomChoice = { filaments: string[]; note?: string | null };
export type CartPurchase = { id: string; lines: CartLine[] };
export const CART_KEY = 'imaginne-cart-v1';
export { cartLineKey };

// Browser storage is untrusted and contains no names, prices, session or customer data.
export function parseCart(raw: string | null): CartLine[] {
  if (!raw || raw.length > 40_000) return [];
  try {
    const parsed = cartSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch { return []; }
}

export function addLine(lines: CartLine[], id: string, quantity: number, colorId: string | null = null, custom: CustomChoice | null = null): CartLine[] {
  if (!productIdSchema.safeParse(id).success || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_CART_QUANTITY) return lines;
  if (colorId !== null && !productIdSchema.safeParse(colorId).success) return lines;
  let filaments: string[] | null = null, note: string | null = null;
  if (custom) {
    const chosen = customFilamentsSchema.safeParse(custom.filaments);
    const written = custom.note ? customNoteSchema.safeParse(custom.note) : null;
    if (colorId !== null || !chosen.success || (written && !written.success)) return lines;
    filaments = chosen.data; note = written?.success ? written.data : null;
  }
  const key = cartLineKey({ id, colorId, filaments, note });
  const existing = lines.find((line) => cartLineKey(line) === key);
  if (existing) return lines.map((line) => cartLineKey(line) === key ? { ...line, quantity: Math.min(MAX_CART_QUANTITY, line.quantity + quantity) } : line);
  return lines.length < MAX_CART_ITEMS
    ? [...lines, { id, quantity, ...(colorId ? { colorId } : {}), ...(filaments ? { filaments } : {}), ...(note ? { note } : {}) }] : lines;
}

export function setLineQuantity(lines: CartLine[], ref: CartLineRef, quantity: number): CartLine[] {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_CART_QUANTITY) return lines;
  const key = cartLineKey(ref);
  return quantity === 0 ? lines.filter((line) => cartLineKey(line) !== key) : lines.map((line) => cartLineKey(line) === key ? { ...line, quantity } : line);
}

// The photos of one line, replaced as a whole. Anything that is not a stored photo path is refused.
export function setLinePhotos(lines: CartLine[], ref: CartLineRef, photos: string[]): CartLine[] {
  const unique = [...new Set(photos)];
  if (unique.length > MAX_ORDER_PHOTOS || !unique.every((path) => orderPhotoPathSchema.safeParse(path).success)) return lines;
  const key = cartLineKey(ref);
  return lines.map((line) => {
    if (cartLineKey(line) !== key) return line;
    const { photos: _previous, ...rest } = line;
    void _previous;
    return unique.length ? { ...rest, photos: unique } : rest;
  });
}

export function subtractPurchasedLines(lines: CartLine[], purchased: CartLine[]): CartLine[] {
  const parsed = cartSchema.safeParse(purchased);
  if (!parsed.success) return lines;
  const quantities = new Map(parsed.data.map((line) => [cartLineKey(line), line.quantity]));
  return lines.flatMap((line) => {
    const quantity = line.quantity - (quantities.get(cartLineKey(line)) ?? 0);
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
}
