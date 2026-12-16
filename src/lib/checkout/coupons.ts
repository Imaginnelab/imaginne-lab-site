import 'server-only';
import type Stripe from 'stripe';
import { z } from '@/lib/zod';
import { createClient } from '@/lib/supabase/server';
import { serverToken } from '@/lib/security/server-token';
import { CHECKOUT_SOURCE } from './constants';

// Coupons at checkout. Every decision (does the code exist, is it live, how much does it take
// off, is there a use left, has this account used it) is made by the database in one locked
// transaction (supabase/migrations/20261219_coupon_redemption.sql). This file only carries the
// answers and makes the matching single-use Stripe coupon.

type Answer<T> = { ok: true; value: T } | { ok: false };
async function call<T>(name: string, args: Record<string, unknown>): Promise<Answer<T>> {
  try {
    const supabase = await createClient();
    const client = supabase as unknown as { rpc(fn: string, params: Record<string, unknown>): { abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }> } };
    const { data, error } = await client.rpc(name, { ...args, ...serverToken() }).abortSignal(AbortSignal.timeout(8_000));
    return error ? { ok: false } : { ok: true, value: data as T };
  } catch { return { ok: false }; }
}

const UUID = z.uuid();
const quoteAnswer = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), code: z.string(), discount_cents: z.number().int().positive() }),
  z.object({ status: z.enum(['invalid', 'used', 'throttled']) }),
]);
const reserveAnswer = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), redemption_id: UUID, code: z.string(), discount_cents: z.number().int().positive(),
    stripe_coupon_id: z.string().nullable().optional() }),
  z.object({ status: z.literal('busy'), session_id: z.string().regex(/^cs_test_[A-Za-z0-9]{1,200}$/) }),
  z.object({ status: z.enum(['invalid', 'used', 'throttled']) }),
]);

export type CouponQuote = z.output<typeof quoteAnswer>;
export type CouponHold = z.output<typeof reserveAnswer>;

export async function quoteCoupon(code: string, subtotalCents: number): Promise<CouponQuote | null> {
  const answer = await call<unknown>('quote_coupon', { p_code: code, p_subtotal: subtotalCents });
  const parsed = answer.ok ? quoteAnswer.safeParse(answer.value) : null;
  return parsed?.success ? parsed.data : null;
}

export async function reserveCoupon(code: string, requestId: string, subtotalCents: number, expiresAt: Date): Promise<CouponHold | null> {
  const answer = await call<unknown>('reserve_coupon', { p_code: code, p_request: requestId, p_subtotal: subtotalCents, p_expires_at: expiresAt.toISOString() });
  const parsed = answer.ok ? reserveAnswer.safeParse(answer.value) : null;
  return parsed?.success ? parsed.data : null;
}

export async function attachCouponStripe(redemption: string, stripeCoupon: string): Promise<boolean> {
  const answer = await call<boolean>('attach_coupon_stripe', { p_redemption: redemption, p_stripe_coupon: stripeCoupon });
  return answer.ok && answer.value === true;
}
export async function attachCouponSession(redemption: string, session: string): Promise<boolean> {
  const answer = await call<boolean>('attach_coupon_session', { p_redemption: redemption, p_session: session });
  return answer.ok && answer.value === true;
}
export const releaseCouponRequest = (redemption: string) => call<null>('release_coupon_request', { p_redemption: redemption });
export const releaseCouponSession = (session: string) => call<null>('release_coupon_session', { p_session: session });
export const confirmCoupon = (session: string, discountCents: number, stripeCoupon: string | null) =>
  call<'none' | 'confirmed' | 'duplicate' | 'mismatch'>('confirm_coupon', { p_session: session, p_discount: discountCents, p_stripe_coupon: stripeCoupon });

// The Stripe coupon made for one hold: its id comes from the hold, so only this store's coupons
// match it, and it can be redeemed once, before the session ends. Amount, never a percentage:
// the database already computed the exact discount on the server's subtotal.
export const stripeCouponId = (redemption: string) => 'il-' + redemption;
export const isStoreCouponId = (id: unknown): id is string =>
  typeof id === 'string' && /^il-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

export async function createStripeCoupon(stripe: Pick<Stripe, 'coupons'>, hold: { redemption_id: string; code: string; discount_cents: number }, expiresAt: Date) {
  const id = stripeCouponId(hold.redemption_id);
  const coupon = await stripe.coupons.create({
    id, name: hold.code.slice(0, 40), amount_off: hold.discount_cents, currency: 'cad', duration: 'once', max_redemptions: 1,
    redeem_by: Math.floor(expiresAt.getTime() / 1000) + 300, metadata: { source: CHECKOUT_SOURCE, redemption_id: hold.redemption_id },
  }, { idempotencyKey: 'checkout-coupon-' + hold.redemption_id });
  if (coupon.id !== id || coupon.livemode || coupon.amount_off !== hold.discount_cents || coupon.currency !== 'cad') throw Error('Unexpected coupon');
  return coupon.id;
}

// What Stripe applied to a session: one discount at most, from a coupon of this store, never a
// promotion code typed on Stripe's page. null when the session carries anything else.
export function sessionDiscount(session: Stripe.Checkout.Session): { cents: number; coupon: string | null } | null {
  const cents = session.total_details?.amount_discount ?? 0;
  if (!Number.isSafeInteger(cents) || cents < 0) return null;
  const discounts = session.discounts ?? [];
  if (discounts.length > 1) return null;
  const entry = discounts[0];
  if (!entry) return cents === 0 ? { cents: 0, coupon: null } : null;
  if (entry.promotion_code) return null;
  const coupon = typeof entry.coupon === 'string' ? entry.coupon : entry.coupon?.id;
  return isStoreCouponId(coupon) ? { cents, coupon } : null;
}
