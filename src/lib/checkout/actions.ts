'use server';

import { createHash } from 'node:crypto';
import { getCurrentUser, siteOpen } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';
import { getCartProducts } from '@/lib/products/queries';
import { filamentLabel } from '@/lib/products/filaments';
import { localePath } from '@/i18n/config';
import type Stripe from 'stripe';
import { checkoutSchema, couponPreviewSchema, sessionIdSchema, type CheckoutError, type CheckoutResult, type CouponPreviewResult } from './schema';
import { prepareCheckoutCart } from './cart';
import { checkoutSettings, stripeClient, validCheckoutUrl, CHECKOUT_SOURCE, INTEGRATION_IDENTIFIER } from './stripe';
import { quoteCartShipping } from '@/lib/shipping/service';
import { takeActionSlot } from '@/lib/rate-limit';
import { checkoutExpiry, releaseReservation, reserveStock, stockItems } from './inventory';
import { attachCouponSession, attachCouponStripe, createStripeCoupon, quoteCoupon, releaseCouponRequest, releaseCouponSession,
  reserveCoupon, type CouponHold } from './coupons';

type HeldCoupon = { id: string; stripeId: string; code: string; cents: number };

// Shows the discount of a code on the checkout page. Holds nothing: the checkout itself holds
// the use. Attempts are limited per account by the database (against guessing codes), and the
// answer never says whether an unknown code exists, is inactive, expired or used up.
export async function previewCoupon(input: unknown): Promise<CouponPreviewResult> {
  const parsed = couponPreviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: 'signIn' };
    if (!(await siteOpen())) return { ok: false, error: 'unavailable' };
    const { locale, lines, subtotalCents, code } = parsed.data;
    const products = await getCartProducts({ locale, ids: [...new Set(lines.map((line) => line.id))] });
    if (!products.ok) return { ok: false, error: 'unavailable' };
    const cart = prepareCheckoutCart(lines, products.products, locale);
    if (!cart.ok) return { ok: false, error: 'cart' };
    if (cart.subtotalCents !== subtotalCents) return { ok: false, error: 'priceChanged' };
    const quote = await quoteCoupon(code, cart.subtotalCents);
    if (!quote) return { ok: false, error: 'unavailable' };
    return quote.status === 'ok' ? { ok: true, code: quote.code, discountCents: quote.discount_cents } : { ok: false, error: quote.status };
  } catch { return { ok: false, error: 'unavailable' }; }
}

// Holds one use of the coupon for this attempt. When the account already has a checkout open
// with the same coupon, that older Stripe session is closed first (it could otherwise still be
// paid, using the coupon twice); one already paid or being paid keeps the coupon.
async function holdCoupon(stripe: Pick<Stripe, 'checkout'>, userId: string, code: string, requestId: string, subtotalCents: number, expiresAt: Date)
  : Promise<{ ok: true; hold: Extract<CouponHold, { status: 'ok' }> } | { ok: false; error: CheckoutError }> {
  let hold = await reserveCoupon(code, requestId, subtotalCents, expiresAt);
  if (hold?.status === 'busy') {
    const previous = await stripe.checkout.sessions.retrieve(hold.session_id);
    if (previous.client_reference_id !== userId) return { ok: false, error: 'unavailable' };
    if (previous.status === 'complete') return { ok: false, error: 'couponUsed' };
    if (previous.status === 'open') await stripe.checkout.sessions.expire(previous.id);
    // Closed now: its stock and its coupon come back at once instead of waiting for the webhook.
    const released = await releaseReservation(previous.id);
    if (!released.ok) return { ok: false, error: 'unavailable' };
    hold = await reserveCoupon(code, requestId, subtotalCents, expiresAt);
  }
  if (!hold || hold.status === 'busy') return { ok: false, error: 'unavailable' };
  if (hold.status === 'ok') return { ok: true, hold };
  return { ok: false, error: ({ invalid: 'couponInvalid', used: 'couponUsed', throttled: 'couponThrottled' } as const)[hold.status] };
}

export async function createCheckout(input: unknown): Promise<CheckoutResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: 'signIn' };
    // Under maintenance no checkout opens, whatever an old tab still shows.
    if (!(await siteOpen())) return { ok: false, error: 'unavailable' };
    const settings = checkoutSettings();
    if (!settings) return { ok: false, error: 'configuration' };
    // Each attempt may create Stripe objects: a per-account limit keeps one account from flooding them.
    if (!(await takeActionSlot('checkout'))) return { ok: false, error: 'unavailable' };
    const { locale, lines, subtotalCents, requestId, shipping, coupon: wanted } = parsed.data;
    const products = await getCartProducts({ locale, ids: [...new Set(lines.map((line) => line.id))] });
    if (!products.ok) return { ok: false, error: 'unavailable' };
    const cart = prepareCheckoutCart(lines, products.products, locale);
    if (!cart.ok) return cart;
    if (cart.subtotalCents !== subtotalCents) return { ok: false, error: 'priceChanged' };
    // The buyer's photos must be files this buyer sent, still stored (the database counts them).
    const photos = [...new Set(cart.lines.flatMap((line) => line.customerPhotos))];
    if (photos.length) {
      if (photos.some((path) => !path.startsWith(user.id + '/'))) return { ok: false, error: 'photosMissing' };
      const supabase = await createClient();
      const owned = await supabase.rpc('order_photos_owned', { p_paths: photos });
      if (owned.error) return { ok: false, error: 'unavailable' };
      if (owned.data !== photos.length) return { ok: false, error: 'photosMissing' };
    }
    const carrierEnabled = process.env.CANADA_POST_ENABLED === 'true';
    if (carrierEnabled && !shipping) return { ok: false, error: 'shippingRequired' };
    if (!carrierEnabled && shipping) return { ok: false, error: 'shippingUnavailable' };
    let shippingAmount = settings.shippingCents;
    let shippingName = { en: 'Shipping', pt: 'Frete', fr: 'Livraison' }[locale];
    if (shipping) {
      const quote = await quoteCartShipping(lines, products.products, shipping.address.postalCode);
      if (!quote.ok) return { ok: false, error: 'shippingUnavailable' };
      const rate = quote.rates.find((rate) => rate.serviceCode === shipping.serviceCode);
      if (!rate || rate.amountCents !== shipping.amountCents) return { ok: false, error: 'shippingChanged' };
      shippingAmount = rate.amountCents;
      shippingName = 'Canada Post · ' + rate.name;
    }
    const stripe = stripeClient(settings);
    let billingCustomerId: string | null = null;
    if (shipping) {
      // The hosted form reads billing details from its Customer, not from the
      // PaymentIntent's shipping address. Scope this snapshot to the verified
      // buyer and checkout attempt so concurrent purchases cannot overwrite it.
      const customerParams = {
        ...(user.email ? { email: user.email } : {}),
        name: user.fullName || shipping.address.name,
        address: { line1: shipping.address.line1, line2: shipping.address.line2, city: shipping.address.city,
          state: shipping.address.province, postal_code: shipping.address.postalCode, country: 'CA' },
        metadata: { source: CHECKOUT_SOURCE, user_id: user.id },
      };
      const customerDigest = createHash('sha256').update(JSON.stringify({ user: user.id, requestId, customerParams })).digest('hex');
      try {
        const customer = await stripe.customers.create(customerParams, { idempotencyKey: 'checkout-billing-' + customerDigest });
        if (customer.livemode || !/^cus_[A-Za-z0-9]{1,200}$/.test(customer.id)) return { ok: false, error: 'unavailable' };
        billingCustomerId = customer.id;
      } catch (error) {
        // Billing prefill is optional. An existing restricted key may support
        // Checkout without Customers access: preserve the validated shipping
        // snapshot and let the buyer enter billing details on the hosted page.
        // Other errors still stop this attempt, including ambiguous network errors.
        const missingPermission = error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 403
          && 'code' in error && error.code === 'more_permissions_required';
        if (!missingPermission) throw error;
      }
    }
    const expiresAt = checkoutExpiry();
    // The coupon: held in the database (one use, this account, this attempt), then a single-use
    // Stripe coupon for exactly the discount the database computed on the server's subtotal.
    let coupon: HeldCoupon | null = null;
    if (wanted) {
      const held = await holdCoupon(stripe, user.id, wanted.code, requestId, cart.subtotalCents, expiresAt);
      if (!held.ok) return held;
      const redemption = held.hold.redemption_id;
      if (held.hold.discount_cents !== wanted.discountCents) {
        await releaseCouponRequest(redemption);
        return { ok: false, error: 'couponChanged' };
      }
      try {
        const stripeId = held.hold.stripe_coupon_id ?? await createStripeCoupon(stripe, held.hold, expiresAt);
        if (!(await attachCouponStripe(redemption, stripeId))) return { ok: false, error: 'couponChanged' };
        coupon = { id: redemption, stripeId, code: held.hold.code, cents: held.hold.discount_cents };
      } catch {
        await releaseCouponRequest(redemption);
        return { ok: false, error: 'unavailable' };
      }
    }
    // Any failure from here gives the coupon's hold back.
    try {
    const params = {
      mode: 'payment' as const,
      // The stock held for this checkout is released when the session expires (SEC-024).
      expires_at: Math.floor(expiresAt.getTime() / 1000),
      locale: { en: 'en' as const, pt: 'pt-BR' as const, fr: 'fr-CA' as const }[locale],
      client_reference_id: user.id,
      ...(billingCustomerId ? { customer: billingCustomerId, customer_update: { address: 'auto' as const, name: 'auto' as const } }
        : user.email ? { customer_email: user.email } : {}),
      integration_identifier: INTEGRATION_IDENTIFIER,
      ...(coupon ? { discounts: [{ coupon: coupon.stripeId }] } : {}),
      metadata: { source: CHECKOUT_SOURCE, order_preview: cart.lines[0].name.slice(0, 250),
        ...(coupon ? { coupon_code: coupon.code, coupon_discount_cents: String(coupon.cents) } : {}),
        order_quantity: String(cart.lines.reduce((sum, line) => sum + line.quantity, 0)),
        ...(cart.lines[0].photo.length <= 500 ? { order_image: cart.lines[0].photo } : {}),
        ...(shipping ? { shipping_carrier: 'canada-post', shipping_service: shipping.serviceCode, shipping_name: shippingName,
          shipping_to_name: shipping.address.name, shipping_line1: shipping.address.line1, shipping_line2: shipping.address.line2,
          shipping_city: shipping.address.city, shipping_province: shipping.address.province, shipping_postal_code: shipping.address.postalCode } : {}) },
      payment_intent_data: { metadata: { source: CHECKOUT_SOURCE, user_id: user.id },
        ...(shipping ? { shipping: { name: shipping.address.name, carrier: 'Canada Post',
          address: { line1: shipping.address.line1, line2: shipping.address.line2, city: shipping.address.city,
            state: shipping.address.province, postal_code: shipping.address.postalCode, country: 'CA' } } } : {}) },
      adaptive_pricing: { enabled: false },
      // The store does not collect tax. An old environment flag cannot enable it.
      automatic_tax: { enabled: false },
      billing_address_collection: 'required' as const,
      // Keep the quoted destination fixed. Hosted Checkout collects billing only;
      // changing its shipping address would invalidate the carrier's rate.
      ...(!shipping ? { shipping_address_collection: { allowed_countries: ['CA' as const] } } : {}),
      shipping_options: [{ shipping_rate_data: {
        type: 'fixed_amount' as const, fixed_amount: { amount: shippingAmount, currency: 'cad' },
        display_name: shippingName,
        tax_behavior: 'exclusive' as const,
      } }],
      success_url: settings.origin + localePath(locale, '/checkout/result') + '?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: settings.origin + localePath(locale, '/checkout') + '?canceled=1',
      line_items: cart.lines.map((line) => ({
        quantity: line.quantity,
        price_data: {
          currency: 'cad', unit_amount: line.unitAmount, tax_behavior: 'exclusive' as const,
          product_data: { name: (line.name + (line.colorName ? ' · ' + line.colorName : '')).slice(0, 250),
            ...(line.photo.startsWith('https://') ? { images: [line.photo] } : {}),
            metadata: { product_id: line.id, color_id: line.colorId ?? '', ...(line.photo.length <= 500 ? { product_image: line.photo } : {}),
              // The filaments picked (ids, and names as shown when buying) and the buyer's note.
              ...(line.customFilaments.length ? { custom_filaments: line.customFilaments.map((filament) => filament.id).join(','),
                custom_colors: line.customFilaments.map((filament) => filamentLabel(filament) + ' ' + filament.hex).join(', ').slice(0, 500),
                ...(line.note ? { custom_note: line.note } : {}) } : {}),
              // Paths in the private bucket (at most 4 × 77 characters); never a public link.
              ...(line.customerPhotos.length ? { customer_photos: line.customerPhotos.join(',') } : {}) } },
        },
      })),
    };
    // A retry of the same attempt and server-validated snapshot reuses its Stripe Session.
    const digest = createHash('sha256').update(JSON.stringify({ user: user.id, requestId, params })).digest('hex');
    const session = await stripe.checkout.sessions.create(params, { idempotencyKey: 'checkout-test-' + digest });
    if (session.livemode || !sessionIdSchema.safeParse(session.id).success || !validCheckoutUrl(session.url)) {
      if (coupon) await releaseCouponRequest(coupon.id);
      return { ok: false, error: 'unavailable' };
    }
    // The coupon's hold follows the session from here: the webhook ends it with the session. A
    // hold given away meanwhile (a newer checkout of the same account) closes this session.
    if (coupon && !(await attachCouponSession(coupon.id, session.id))) {
      await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
      return { ok: false, error: 'couponChanged' };
    }
    // Holds the quantities until the session expires; two buyers cannot both get the last unit.
    // Without a hold the session is closed at once, so it can never be paid.
    const hold = await reserveStock(session.id, stockItems(cart.lines), expiresAt);
    if (!hold.ok || !hold.value) {
      await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
      if (coupon) await releaseCouponSession(session.id);
      return { ok: false, error: hold.ok ? 'stock' : 'unavailable' };
    }
    return { ok: true, url: session.url, sessionId: session.id };
    } catch {
      if (coupon) await releaseCouponRequest(coupon.id);
      return { ok: false, error: 'unavailable' };
    }
  } catch { return { ok: false, error: 'unavailable' }; }
}
