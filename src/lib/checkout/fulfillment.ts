import 'server-only';
import type Stripe from 'stripe';
import { CHECKOUT_SOURCE } from './constants';
import { paymentStatus } from './status';
import { extendReservation, fulfillCheckout, recordRefund, releaseReservation, type StockItem } from './inventory';
import { noteSecurityEvent } from '@/lib/security/events';
import { confirmCoupon, isStoreCouponId, sessionDiscount } from './coupons';
import { sendOrderPaidEmail, sendOrderRefundEmail } from '@/lib/email/order-emails';

// What the store does with a verified Stripe event (the route checks the signature first).
// The event payload is only a hint: the session is read again from Stripe before anything
// changes, as Stripe recommends. Every outcome is idempotent, so repeated, concurrent or
// out-of-order deliveries are harmless. An answer of 500 asks Stripe to send the event again.
export type FulfillmentAnswer = { status: number; body: Record<string, unknown> };
type Client = Pick<Stripe, 'checkout'> & Partial<Pick<Stripe, 'coupons'>>;

// The single-use Stripe coupon of a finished session is no longer needed (the session keeps its
// discount). Best effort: a leftover one has max_redemptions 1 and an end date anyway.
async function dropCoupon(stripe: Client, session: Stripe.Checkout.Session) {
  const entry = session.discounts?.[0];
  const id = typeof entry?.coupon === 'string' ? entry.coupon : entry?.coupon?.id;
  if (stripe.coupons && isStoreCouponId(id)) await stripe.coupons.del(id).catch(() => undefined);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SESSION = /^cs_test_[A-Za-z0-9]{1,200}$/;
const ok = (body: Record<string, unknown>): FulfillmentAnswer => ({ status: 200, body: { received: true, ...body } });
const retry = (reason: string): FulfillmentAnswer => ({ status: 500, body: { received: false, reason } });
const HANDLED = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'checkout.session.expired', 'charge.refunded'] as const;

const isStoreSession = (session: Stripe.Checkout.Session) => !session.livemode && SESSION.test(session.id) && session.mode === 'payment'
  && session.metadata?.source === CHECKOUT_SOURCE;

// Reconciles what Stripe charged with what the store sold: currency, environment, buyer, and
// the total equal to the sum of the lines plus shipping. Returns the items, or null.
export function reconcile(session: Stripe.Checkout.Session, lines: Stripe.LineItem[]): StockItem[] | null {
  if (session.currency !== 'cad' || session.livemode || !UUID.test(session.client_reference_id ?? '')) return null;
  if (!Number.isSafeInteger(session.amount_total) || (session.amount_total ?? 0) <= 0 || !lines.length || lines.length > 50) return null;
  const items: StockItem[] = [];
  let sum = 0;
  for (const line of lines) {
    const product = line.price?.product;
    const id = product && typeof product === 'object' && !('deleted' in product && product.deleted) ? product.metadata?.product_id : undefined;
    if (line.currency !== 'cad' || !id || !UUID.test(id) || !Number.isSafeInteger(line.quantity) || (line.quantity ?? 0) < 1 || (line.quantity ?? 0) > 99) return null;
    if (!Number.isSafeInteger(line.amount_total) || line.amount_total < 0) return null;
    sum += line.amount_total;
    items.push({ product_id: id, quantity: line.quantity ?? 0 });
  }
  const shipping = session.shipping_cost?.amount_total ?? 0;
  if (!Number.isSafeInteger(shipping) || shipping < 0 || sum + shipping !== session.amount_total) return null;
  return items;
}

async function sessionEvent(stripe: Client, type: string, id: string): Promise<FulfillmentAnswer> {
  const session = await stripe.checkout.sessions.retrieve(id);
  if (!isStoreSession(session)) return ok({ ignored: true });
  if (type === 'checkout.session.expired' || type === 'checkout.session.async_payment_failed' || session.status === 'expired') {
    const released = await releaseReservation(session.id);
    if (released.ok) await dropCoupon(stripe, session);
    return released.ok ? ok({ status: type === 'checkout.session.async_payment_failed' ? 'failed' : 'expired' }) : retry('release');
  }
  const status = paymentStatus(session);
  if (status !== 'paid') {
    // Completed, waiting for a delayed payment method: keep the stock held while it settles.
    if (session.status === 'complete') {
      const held = await extendReservation(session.id, new Date(Date.now() + 7 * 24 * 60 * 60_000));
      if (!held.ok) return retry('extend');
    }
    return ok({ status: 'pending' });
  }
  const lines = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100, expand: ['data.price.product'] });
  const items = lines.has_more ? null : reconcile(session, lines.data);
  if (!items) {
    await noteSecurityEvent('payment_mismatch', { session_id: session.id, amount_total: session.amount_total ?? null, currency: session.currency ?? null });
    return ok({ status: 'mismatch' });
  }
  // The discount must be exactly the one this store held for this session, from its own
  // single-use coupon; anything else (a promotion code, a second discount, another amount) is
  // refused like any other mismatch. The hold becomes a counted use here, exactly once.
  const discount = sessionDiscount(session);
  const coupon = discount ? await confirmCoupon(session.id, discount.cents, discount.coupon) : null;
  if (coupon && !coupon.ok) return retry('coupon');
  if (!discount || coupon?.ok && coupon.value === 'mismatch') {
    await noteSecurityEvent('payment_mismatch', { session_id: session.id, amount_total: session.amount_total ?? null, reason: 'discount' });
    return ok({ status: 'mismatch' });
  }
  const result = await fulfillCheckout(session.id, session.client_reference_id, session.amount_total ?? 0, 'cad', items);
  if (!result.ok) return retry('fulfill');
  // The buyer's confirmation, with the receipt. A temporary failure asks Stripe for the event
  // again (everything above is idempotent); the e-mail is marked on the order once it is sent.
  if (result.value === 'fulfilled' || result.value === 'duplicate') {
    const email = await sendOrderPaidEmail(stripe, session);
    // Resend's daily quota used up (free plan): Stripe's later deliveries, for up to three days,
    // send it once the quota is back. Each refusal is logged for the admin dashboard.
    if (email === 'retry' || email === 'limited') return retry('email');
  }
  await dropCoupon(stripe, session);
  return ok({ status: 'paid', fulfillment: result.value });
}

async function refundEvent(stripe: Client, charge: Stripe.Charge): Promise<FulfillmentAnswer> {
  const intent = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
  if (charge.livemode || !intent || !Number.isSafeInteger(charge.amount_refunded)) return ok({ ignored: true });
  const sessions = await stripe.checkout.sessions.list({ payment_intent: intent, limit: 1 });
  const session = sessions.data[0];
  if (!session || !isStoreSession(session)) return ok({ ignored: true });
  const recorded = await recordRefund(session.id, charge.amount_refunded);
  if (!recorded.ok) return retry('refund');
  // Not fulfilled yet (events out of order): Stripe sends this one again later.
  if (recorded.value === 'unknown') return retry('refund-before-payment');
  if (recorded.value !== 'unchanged') {
    // Shown on the order pages. Cumulative and only ever raised, like the database record.
    const before = Number(session.metadata?.order_refunded_cents ?? '0');
    if (!(before >= charge.amount_refunded)) {
      await stripe.checkout.sessions.update(session.id, { metadata: { order_refunded_cents: String(charge.amount_refunded) } },
        { idempotencyKey: 'order-refund-' + session.id + '-' + charge.amount_refunded });
      // Best effort: the refund itself is already recorded and shown on the order page.
      const earlier = Number.isSafeInteger(before) && before > 0 ? before : 0;
      await sendOrderRefundEmail(stripe, session, charge.amount_refunded - earlier, charge.amount_refunded);
    }
  }
  return ok({ status: 'refund', refund: recorded.value });
}

export async function handleStoreEvent(stripe: Client, event: Stripe.Event): Promise<FulfillmentAnswer> {
  if (!(HANDLED as readonly string[]).includes(event.type)) return ok({});
  try {
    if (event.type === 'charge.refunded') return await refundEvent(stripe, event.data.object as Stripe.Charge);
    const id = (event.data.object as { id?: unknown }).id;
    if (typeof id !== 'string' || !SESSION.test(id)) return ok({ ignored: true });
    return await sessionEvent(stripe, event.type, id);
  } catch {
    return retry('provider');
  }
}
