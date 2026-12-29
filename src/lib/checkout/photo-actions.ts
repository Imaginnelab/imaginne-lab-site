'use server';

import { z } from '@/lib/zod';
import { getCurrentUser, siteOpen } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';
import { serverToken } from '@/lib/security/server-token';
import { sniffImage } from '@/lib/contact/attachments';
import { MAX_CART_ITEMS, MAX_ORDER_PHOTOS, orderPhotoPathSchema } from '@/lib/products/input';
import { ORDER_PHOTO_LIMITS, type OrderPhotoLinks, type OrderPhotoResult } from './order-photos';

const BUCKET = 'order-photos';

// One photo per call, sent by a signed-in buyer as FormData with a single "file" entry. The bytes
// must really be a JPEG, PNG or WebP within the limit. The file is stored under a one-time ticket
// the browser never sees, in the buyer's own folder of a private bucket, and the ticket is spent
// at once (see 20261229_product_options). The answer is the stored path or a short code.
export async function uploadOrderPhoto(form: unknown): Promise<OrderPhotoResult> {
  if (!(form instanceof FormData) || [...form.keys()].some((key) => key !== 'file')) return { ok: false, error: 'invalid' };
  const entries = form.getAll('file');
  const entry = entries[0];
  if (entries.length !== 1 || !(entry instanceof Blob) || entry.size < 16 || entry.size > ORDER_PHOTO_LIMITS.bytes) return { ok: false, error: 'invalid' };
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: 'signIn' };
    // Under maintenance nothing is received, not even from a page opened before it.
    if (!(await siteOpen())) return { ok: false, error: 'unavailable' };
    const bytes = new Uint8Array(await entry.arrayBuffer());
    const kind = bytes.length === entry.size ? sniffImage(bytes) : null;
    if (!kind) return { ok: false, error: 'invalid' };
    const supabase = await createClient();
    const created = await supabase.rpc('create_order_photo_ticket', { ...serverToken() });
    if (created.error) return { ok: false, error: created.error.code === '54000' ? 'rateLimited' : 'unavailable' };
    const ticket = z.uuid().parse(created.data);
    const path = user.id + '/' + ticket + '.' + kind.extension;
    const stored = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: kind.type, upsert: false, cacheControl: '3600' });
    // Spent whatever happened: a ticket never serves twice.
    const spent = await supabase.rpc('finish_order_photo_ticket', { p_ticket: ticket, ...serverToken() });
    if (stored.error || spent.error || spent.data !== true) return { ok: false, error: 'unavailable' };
    return { ok: true, path };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

// Short-lived links to show the buyer the photos already sent (after a reload, on the checkout
// page). Storage answers only for the buyer's own files (RLS); other paths are left out.
const pathsSchema = z.array(orderPhotoPathSchema).min(1).max(MAX_CART_ITEMS * MAX_ORDER_PHOTOS);
export async function orderPhotoLinks(input: unknown): Promise<OrderPhotoLinks> {
  const parsed = pathsSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false };
    const own = [...new Set(parsed.data)].filter((path) => path.startsWith(user.id + '/'));
    if (!own.length) return { ok: true, urls: {} };
    const supabase = await createClient();
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(own, 600);
    if (error || !data) return { ok: false };
    return { ok: true, urls: Object.fromEntries(data.flatMap((item) => item.path && item.signedUrl && !item.error ? [[item.path, item.signedUrl]] : [])) };
  } catch { return { ok: false }; }
}
