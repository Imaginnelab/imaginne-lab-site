import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { serverToken } from '@/lib/security/server-token';

// Stock holds, fulfillment and refunds, decided atomically by the database
// (supabase/migrations/20261213_store_integrity.sql). Only this server may call them.
export type StockItem = { product_id: string; quantity: number };
type Answer<T> = { ok: true; value: T } | { ok: false };

async function call<T>(name: string, args: Record<string, unknown>): Promise<Answer<T>> {
  try {
    const supabase = await createClient();
    // Called on the client itself: a detached rpc loses its `this`.
    const client = supabase as unknown as { rpc(fn: string, params: Record<string, unknown>): { abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }> } };
    const { data, error } = await client.rpc(name, { ...args, ...serverToken() }).abortSignal(AbortSignal.timeout(8_000));
    return error ? { ok: false } : { ok: true, value: data as T };
  } catch { return { ok: false }; }
}

export const reserveStock = (session: string, items: StockItem[], expiresAt: Date) =>
  call<boolean>('reserve_stock', { p_session: session, p_items: items, p_expires_at: expiresAt.toISOString() });
export const extendReservation = (session: string, expiresAt: Date) =>
  call<null>('extend_reservation', { p_session: session, p_expires_at: expiresAt.toISOString() });
export const releaseReservation = (session: string) => call<null>('release_reservation', { p_session: session });
export const fulfillCheckout = (session: string, user: string | null, amount: number, currency: string, items: StockItem[]) =>
  call<'fulfilled' | 'duplicate' | 'oversold'>('fulfill_checkout', { p_session: session, p_user: user, p_amount: amount, p_currency: currency, p_items: items });
export const recordRefund = (session: string, refundedCents: number) =>
  call<'unknown' | 'unchanged' | 'partial' | 'full'>('record_refund', { p_session: session, p_refunded_cents: refundedCents });

// Lines of the same product (one per colour) are held and sold together.
export function stockItems(lines: readonly { id: string; quantity: number }[]): StockItem[] {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.id, (totals.get(line.id) ?? 0) + line.quantity);
  return [...totals].map(([product_id, quantity]) => ({ product_id, quantity }));
}

// Checkout sessions last 30 to 35 minutes: the hold ends with them. The time is rounded to five
// minutes so a retried request builds the same Stripe parameters (same idempotency key).
export function checkoutExpiry(now = Date.now()): Date {
  const step = 5 * 60_000;
  return new Date(Math.ceil((now + 30 * 60_000 + 30_000) / step) * step);
}
