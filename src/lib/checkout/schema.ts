import { z } from '@/lib/zod';
import { locales } from '@/i18n/config';
import { cartSchema } from '@/lib/products/input';
import { shippingChoiceSchema } from '@/lib/shipping/schema';

export const MAX_CHECKOUT_CENTS = 99_999_999;
// Same shape the admin page allows (and the database checks): letters, digits, - and _.
export const COUPON_CODE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
export const couponCodeSchema = z.string().trim().max(32).transform((value) => value.toUpperCase()).pipe(z.string().regex(COUPON_CODE));
// One coupon per order: a single code with the discount the buyer was shown.
export const checkoutCouponSchema = z.object({ code: couponCodeSchema, discountCents: z.number().int().min(1).max(MAX_CHECKOUT_CENTS) }).strict();
export const checkoutSchema = z.object({
  locale: z.enum(locales),
  lines: cartSchema.refine((lines) => lines.length > 0),
  subtotalCents: z.number().int().min(1).max(MAX_CHECKOUT_CENTS),
  requestId: z.string().uuid(),
  shipping: shippingChoiceSchema.optional(),
  coupon: checkoutCouponSchema.optional(),
}).strict();
export const couponPreviewSchema = z.object({
  locale: z.enum(locales),
  lines: cartSchema.refine((lines) => lines.length > 0),
  subtotalCents: z.number().int().min(1).max(MAX_CHECKOUT_CENTS),
  code: couponCodeSchema,
}).strict();
export type CouponError = 'invalid' | 'used' | 'throttled' | 'signIn' | 'unavailable' | 'priceChanged' | 'cart';
export type CouponPreviewResult = { ok: true; code: string; discountCents: number } | { ok: false; error: CouponError };
export const sessionIdSchema = z.string().regex(/^cs_test_[A-Za-z0-9]{1,200}$/);

export type CheckoutError = 'invalid' | 'signIn' | 'unavailable' | 'configuration' | 'productUnavailable' | 'colorUnavailable' | 'stock' | 'priceChanged' | 'taxConfiguration' | 'shippingRequired' | 'shippingChanged' | 'shippingUnavailable'
  | 'couponInvalid' | 'couponUsed' | 'couponChanged' | 'couponThrottled' | 'photosRequired' | 'photosMissing';
export type CheckoutResult = { ok: true; url: string; sessionId: string } | { ok: false; error: CheckoutError };
