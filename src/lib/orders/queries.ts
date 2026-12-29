import 'server-only';
import type Stripe from 'stripe';
import { getAdmin, getCurrentUser, type CurrentUser } from '@/lib/dal';
import { checkoutSettings, stripeClient } from '@/lib/checkout/stripe';
import { sessionIdSchema } from '@/lib/checkout/schema';
import { MAX_ORDER_PHOTOS, ORDER_PHOTO_PATH, productIdSchema } from '@/lib/products/input';
import { createClient } from '@/lib/supabase/server';
import { SUPABASE_URL } from '@/lib/env';
import { isStoreOrder, orderStatus, orderRevision, refundedCents, fulfillmentStatuses, type OrderItem, type OrderSummary, type OrderDetailResult, type OrderListResult } from './model';
import { decodeOrderCursor, encodeOrderCursor } from './cursor';

// Every list shows twenty items a page.
export const ORDER_PAGE = 20;
import { adminOrderFiltersSchema, defaultOrderFilters, matchesOrderFilters, orderCreatedRange, type AdminOrderFilters } from './filters';
import { shippingAddressSchema } from '@/lib/shipping/schema';

function safeImage(url: unknown): string | null {
  return typeof url === 'string' && url.startsWith(SUPABASE_URL + '/storage/v1/object/public/product-images/') && url.length <= 1000 ? url : null;
}
function date(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(value)) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}
function summary(session: Stripe.Checkout.Session): OrderSummary {
  const quantity = Number(session.metadata?.order_quantity);
  return { id: session.id, number: session.id.slice(-10).toUpperCase(), createdAt: new Date(session.created * 1000).toISOString(),
    status: orderStatus(session), amountCents: session.amount_total ?? 0,
    preview: (session.metadata?.order_preview ?? '').slice(0, 250), quantity: Number.isInteger(quantity) && quantity > 0 && quantity <= 4950 ? quantity : null,
    image: safeImage(session.metadata?.order_image), estimatedDelivery: date(session.metadata?.order_estimated_delivery) };
}

async function listOrders(user: CurrentUser, admin: boolean, input: unknown, filters: AdminOrderFilters = defaultOrderFilters): Promise<OrderListResult> {
  const settings = checkoutSettings();
  if (!settings) return { ok: false, error: 'configuration' };
  const scope = (admin ? 'admin:' : 'customer:') + user.id + (admin ? ':' + JSON.stringify(filters) : '');
  const cursor = input === undefined ? undefined : decodeOrderCursor(input, scope, settings.key);
  if (input !== undefined && !cursor) return { ok: false, error: 'notFound' };
  try {
    const stripe = stripeClient(settings);
    let after = cursor?.id;
    const found: Stripe.Checkout.Session[] = [];
    let hasMore = false;
    const created = admin ? orderCreatedRange(filters) : undefined;
    // Authorize exclusively by the verified user ID. Email is deliberately not a
    // provider filter: purchases must survive a subsequent account email change.
    for (let page = 0; page < 5; page++) {
      const result = await stripe.checkout.sessions.list({ limit: 100, status: 'complete', ...(after ? { starting_after: after } : {}), ...(created ? { created } : {}) });
      found.push(...result.data.filter((session) => isStoreOrder(session) && (admin ? matchesOrderFilters(session, filters) : session.client_reference_id === user.id)));
      hasMore = result.has_more;
      after = result.data.at(-1)?.id;
      if (found.length > ORDER_PAGE || !hasMore) break;
      if (!after) break;
    }
    const page = found.slice(0, ORDER_PAGE);
    const orders = await Promise.all(page.map(async (session) => {
      const order = summary(session);
      if (!order.preview) {
        try {
          const items = await stripe.checkout.sessions.listLineItems(session.id, { limit: 1, expand: ['data.price.product'] });
          const first = items.data[0];
          if (first) { order.preview = first.description ?? ''; order.quantity = items.has_more ? null : first.quantity;
            const product = first.price?.product;
            if (typeof product === 'object' && product && !product.deleted) order.image = safeImage(product.images?.[0]); }
        } catch { /* The order remains visible if its optional preview is unavailable. */ }
      }
      return order;
    }));
    const nextId = found.length > ORDER_PAGE ? page.at(-1)!.id : hasMore ? after : null;
    const number = cursor?.page ?? 1;
    const back = cursor?.back ?? [];
    // The page before is the last remembered start; a history cut short goes back to the first.
    const previous = number === 1 ? null : back.length && back.at(-1) ? encodeOrderCursor({ id: back.at(-1)!, page: number - 1, back: back.slice(0, -1) }, scope, settings.key) : '';
    return { ok: true, orders, page: number, previous,
      next: nextId ? encodeOrderCursor({ id: nextId, page: number + 1, back: [...back, cursor?.id ?? ''] }, scope, settings.key) : null };
  } catch { return { ok: false, error: 'unavailable' }; }
}

export async function listMyOrders(after?: unknown): Promise<OrderListResult> {
  const user = await getCurrentUser();
  return user ? listOrders(user, false, after) : { ok: false, error: 'signIn' };
}
export async function listAdminOrders(after?: unknown, filters?: unknown): Promise<OrderListResult> {
  const admin = await getAdmin();
  if (!admin) return { ok: false, error: 'signIn' };
  const parsed = adminOrderFiltersSchema.safeParse(filters ?? {});
  return parsed.success ? listOrders(admin, true, after, parsed.data) : { ok: false, error: 'filters' };
}

// How many store orders there are, for the Orders tab. Orders live only in Stripe, which has no
// count, so the pages are read up to a limit and more than that is shown as "N+". Null when unreadable.
export const ORDER_COUNT_PAGES = 10;
export async function countAdminOrders(): Promise<{ count: number; more: boolean } | null> {
  if (!(await getAdmin())) return null;
  const settings = checkoutSettings();
  if (!settings) return null;
  try {
    const stripe = stripeClient(settings);
    let count = 0, after: string | undefined;
    for (let page = 0; page < ORDER_COUNT_PAGES; page++) {
      const result = await stripe.checkout.sessions.list({ limit: 100, status: 'complete', ...(after ? { starting_after: after } : {}) });
      count += result.data.filter(isStoreOrder).length;
      after = result.data.at(-1)?.id;
      if (!result.has_more || !after) return { count, more: false };
    }
    return { count, more: true };
  } catch { return null; }
}

type OrderReader = Pick<Stripe, 'checkout'> & Partial<Pick<Stripe, 'paymentIntents'>>;

async function readOrder(id: unknown, user: CurrentUser, admin: boolean, receipt = false): Promise<OrderDetailResult> {
  const parsed = sessionIdSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: 'notFound' };
  const settings = checkoutSettings();
  if (!settings) return { ok: false, error: 'configuration' };
  try {
    const stripe = stripeClient(settings);
    const session = await stripe.checkout.sessions.retrieve(parsed.data);
    if (!isStoreOrder(session) || (!admin && session.client_reference_id !== user.id)) return { ok: false, error: 'notFound' };
    if (receipt && session.payment_status !== 'paid') return { ok: false, error: 'notFound' };
    const result = await orderDetail(stripe, session, receipt);
    return result.ok && !receipt ? { ok: true, order: { ...result.order, items: await signPhotos(result.order.items) } } : result;
  } catch { return { ok: false, error: 'unavailable' }; }
}

// Short-lived links to the buyer's photos. Storage policies decide: the buyer reads their own folder,
// admins read all; a photo nobody may read (or that is gone) simply stays without a link.
async function signPhotos(items: OrderItem[]): Promise<OrderItem[]> {
  const paths = items.flatMap((item) => item.photos.map((photo) => photo.path));
  if (!paths.length) return items;
  try {
    const supabase = await createClient();
    const { data } = await supabase.storage.from('order-photos').createSignedUrls(paths, 600);
    const urls = new Map((data ?? []).flatMap((item) => item.path && item.signedUrl && !item.error ? [[item.path, item.signedUrl] as const] : []));
    return items.map((item) => ({ ...item, photos: item.photos.map((photo) => ({ path: photo.path, url: urls.get(photo.path) ?? null })) }));
  } catch { return items; }
}

// Paths of the buyer's photos kept on a line: only well-formed files in the buyer's own folder.
export function orderPhotoPaths(value: unknown, owner: string | null): string[] {
  if (typeof value !== 'string' || !owner) return [];
  const paths = value.split(',').filter((path) => ORDER_PHOTO_PATH.test(path) && path.startsWith(owner + '/'));
  return [...new Set(paths)].slice(0, MAX_ORDER_PHOTOS);
}

// The whole order as the pages, the receipt and the e-mails show it, read from Stripe. The caller
// has already checked that the session is a store order and who may see it. withMethod also asks
// Stripe which payment method was used (the receipt shows it).
export async function orderDetail(stripe: OrderReader, session: Stripe.Checkout.Session, withMethod = false): Promise<OrderDetailResult> {
  try {
    const paymentConfirmed = session.payment_status === 'paid';
    let paymentMethod: string | null = null;
    if (withMethod && session.payment_intent && stripe.paymentIntents) {
      try {
        // Inspect the method actually used, never the list of methods offered by Checkout.
        const intent = typeof session.payment_intent === 'string'
          ? await stripe.paymentIntents.retrieve(session.payment_intent, { expand: ['payment_method'] }) : session.payment_intent;
        const method = intent.payment_method;
        if (method && typeof method !== 'string') paymentMethod = method.type;
      } catch { /* Older/restricted records can still be downloaded with an unknown method. */ }
    }
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100, expand: ['data.price.product'] });
    if (lineItems.has_more) return { ok: false, error: 'unavailable' };
    const shipping = session.collected_information?.shipping_details;
    const address = shipping?.address;
    const quotedAddress = session.metadata?.shipping_carrier === 'canada-post' ? shippingAddressSchema.safeParse({
      name: session.metadata.shipping_to_name, line1: session.metadata.shipping_line1, line2: session.metadata.shipping_line2 ?? '',
      city: session.metadata.shipping_city, province: session.metadata.shipping_province, postalCode: session.metadata.shipping_postal_code,
    }) : null;
    const trackingNumber = /^[A-Za-z0-9 -]{1,50}$/.test(session.metadata?.order_tracking ?? '') ? session.metadata!.order_tracking : '';
    const timeline = Object.fromEntries(fulfillmentStatuses.flatMap((status) => {
      const at = date(session.metadata?.['order_at_' + status]); return at ? [[status, at]] : [];
    }));
    return { ok: true, order: { ...summary(session),
      paymentConfirmed, customerName: session.customer_details?.name || (quotedAddress?.success ? quotedAddress.data.name : shipping?.name) || '', paymentMethod,
      items: lineItems.data.map((line) => {
        const product = line.price?.product;
        const expanded = typeof product === 'object' && product && !product.deleted ? product : null;
        const productId = productIdSchema.safeParse(expanded?.metadata?.product_id);
        // Before the coupon: the discount is shown once, as its own line in the summary.
        return { name: line.description ?? '', quantity: line.quantity ?? 1, amountCents: line.amount_subtotal ?? line.amount_total,
          image: safeImage(expanded?.images?.[0]) ?? safeImage(expanded?.metadata?.product_image), productId: productId.success ? productId.data : null,
          photos: orderPhotoPaths(expanded?.metadata?.customer_photos, session.client_reference_id).map((path) => ({ path, url: null })) };
      }),
      subtotalCents: session.amount_subtotal ?? 0, shippingCents: session.total_details?.amount_shipping ?? 0, taxCents: session.total_details?.amount_tax ?? 0, refundedCents: refundedCents(session),
      discountCents: Math.max(0, session.total_details?.amount_discount ?? 0),
      couponCode: /^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(session.metadata?.coupon_code ?? '') ? session.metadata!.coupon_code : null,
      shippingService: session.metadata?.shipping_carrier === 'canada-post' ? (session.metadata.shipping_name ?? '').slice(0, 200) || null : null,
      recipient: quotedAddress?.success ? { ...quotedAddress.data, country: 'CA' } : shipping && address ? { name: shipping.name, line1: address.line1 ?? '', line2: address.line2 ?? '', city: address.city ?? '',
        province: address.state ?? '', postalCode: address.postal_code ?? '', country: address.country ?? '' } : null,
      trackingNumber, trackingUrl: trackingNumber ? 'https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=' + encodeURIComponent(trackingNumber) : null,
      revision: orderRevision(session), timeline,
    } };
  } catch { return { ok: false, error: 'unavailable' }; }
}
export async function getMyOrder(id: unknown): Promise<OrderDetailResult> {
  const user = await getCurrentUser();
  return user ? readOrder(id, user, false) : { ok: false, error: 'signIn' };
}
export async function getMyOrderReceipt(id: unknown): Promise<OrderDetailResult> {
  const user = await getCurrentUser();
  return user ? readOrder(id, user, false, true) : { ok: false, error: 'signIn' };
}
export async function getAdminOrder(id: unknown): Promise<OrderDetailResult> {
  const admin = await getAdmin();
  return admin ? readOrder(id, admin, true) : { ok: false, error: 'signIn' };
}
