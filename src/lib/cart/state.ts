import { cartLineKey, cartSchema, customColorsSchema, MAX_CART_ITEMS, MAX_CART_QUANTITY, MAX_ORDER_PHOTOS, orderPhotoPathSchema, productIdSchema } from '@/lib/products/input';

// custom: colours the buyer described themselves (instead of colorId). photos: the photos they
// sent for a product made from their own photo.
export type CartLine = { id: string; quantity: number; colorId?: string | null; custom?: string; photos?: string[] };
export type CartLineRef = Pick<CartLine, 'id' | 'colorId' | 'custom'>;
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

export function addLine(lines: CartLine[], id: string, quantity: number, colorId: string | null = null, custom: string | null = null): CartLine[] {
  if (!productIdSchema.safeParse(id).success || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_CART_QUANTITY) return lines;
  if (colorId !== null && !productIdSchema.safeParse(colorId).success) return lines;
  const described = custom === null ? null : customColorsSchema.safeParse(custom);
  if (described && (!described.success || colorId !== null)) return lines;
  const text = described?.success ? described.data : null;
  const key = cartLineKey({ id, colorId, custom: text });
  const existing = lines.find((line) => cartLineKey(line) === key);
  if (existing) return lines.map((line) => cartLineKey(line) === key ? { ...line, quantity: Math.min(MAX_CART_QUANTITY, line.quantity + quantity) } : line);
  return lines.length < MAX_CART_ITEMS ? [...lines, { id, quantity, ...(colorId ? { colorId } : {}), ...(text ? { custom: text } : {}) }] : lines;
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
