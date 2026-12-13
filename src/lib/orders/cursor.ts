import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { sessionIdSchema } from '@/lib/checkout/schema';

const key = (secret: string) => createHash('sha256').update('imaginne-order-pagination-v1:' + secret).digest();

// Where a page of orders starts: after the order `id`, being page `page`. `back` holds where
// the earlier pages started ('' for the first), the newest last, so "previous" can be a link.
// Only the last pages are kept; past them, "previous" goes back to the first page.
export type OrderCursor = { id: string; page: number; back: string[] };
export const ORDER_CURSOR_BACK = 12;
const MAX_LENGTH = 2400;

// Scanning Stripe may pass another customer's Session ID. Encrypt the cursor and
// bind it to the verified caller so no such IDs are disclosed or accepted as authority.
export function encodeOrderCursor(cursor: OrderCursor, scope: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret), iv, { authTagLength: 16 });
  const payload = { id: cursor.id, page: cursor.page, back: cursor.back.slice(-ORDER_CURSOR_BACK), scope };
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
export function decodeOrderCursor(input: unknown, scope: string, secret: string): OrderCursor | null {
  if (typeof input !== 'string' || input.length > MAX_LENGTH || !/^[A-Za-z0-9_-]{40,}$/.test(input)) return null;
  try {
    const bytes = Buffer.from(input, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key(secret), bytes.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(bytes.subarray(12, 28));
    const data = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
    const parsed = sessionIdSchema.safeParse(data.id);
    const back = Array.isArray(data.back) && data.back.length <= ORDER_CURSOR_BACK
      && data.back.every((item: unknown) => item === '' || sessionIdSchema.safeParse(item).success) ? data.back as string[] : null;
    const page = Number.isInteger(data.page) && data.page >= 2 && data.page <= 10_000 ? data.page as number : null;
    return data.scope === scope && parsed.success && back && page ? { id: parsed.data, page, back } : null;
  } catch { return null; }
}
