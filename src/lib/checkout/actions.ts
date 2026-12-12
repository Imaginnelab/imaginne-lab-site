'use server';

import { createHash } from 'node:crypto';
import { getCurrentUser } from '@/lib/dal';
import { getCartProducts } from '@/lib/products/queries';
import { localePath } from '@/i18n/config';
import { checkoutSchema, sessionIdSchema, type CheckoutResult } from './schema';
import { prepareCheckoutCart } from './cart';
import { checkoutSettings, stripeClient, validCheckoutUrl, CHECKOUT_SOURCE, INTEGRATION_IDENTIFIER } from './stripe';
import { quoteCartShipping } from '@/lib/shipping/service';
import { takeActionSlot } from '@/lib/rate-limit';
import { checkoutExpiry, reserveStock, stockItems } from './inventory';

export async function createCheckout(input: unknown): Promise<CheckoutResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: 'signIn' };
    const settings = checkoutSettings();
    if (!settings) return { ok: false, error: 'configuration' };
    // Each attempt may create Stripe objects: a per-account limit keeps one account from flooding them.
    if (!(await takeActionSlot('checkout'))) return { ok: false, error: 'unavailable' };
    const { locale, lines, subtotalCents, requestId, shipping } = parsed.data;
    const products = await getCartProducts({ locale, ids: [...new Set(lines.map((line) => line.id))] });
    if (!products.ok) return { ok: false, error: 'unavailable' };
    const cart = prepareCheckoutCart(lines, products.products, locale);
    if (!cart.ok) return cart;
    if (cart.subtotalCents !== subtotalCents) return { ok: false, error: 'priceChanged' };
    const carrierEnabled = process.env.CANADA_POST_ENABLED === 'true';
    if (carrierEnabled && !shipping) return { ok: false, error: 'shippingRequired' };
    if (!carrierEnabled && shipping) return { ok: false, error: 'shippingUnavailable' };
    let shippingAmount = settings.shippingCents;
    let shippingName = { en: 'Simulated test shipping', pt: 'Frete de teste simulado', fr: 'Livraison de test simulée' }[locale];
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
    const params = {
      mode: 'payment' as const,
      // The stock held for this checkout is released when the session expires (SEC-024).
      expires_at: Math.floor(expiresAt.getTime() / 1000),
      locale: { en: 'en' as const, pt: 'pt-BR' as const, fr: 'fr-CA' as const }[locale],
      client_reference_id: user.id,
      ...(billingCustomerId ? { customer: billingCustomerId, customer_update: { address: 'auto' as const, name: 'auto' as const } }
        : user.email ? { customer_email: user.email } : {}),
      integration_identifier: INTEGRATION_IDENTIFIER,
      metadata: { source: CHECKOUT_SOURCE, order_preview: cart.lines[0].name.slice(0, 250),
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
            metadata: { product_id: line.id, color_id: line.colorId ?? '', ...(line.photo.length <= 500 ? { product_image: line.photo } : {}) } },
        },
      })),
    };
    // A retry of the same attempt and server-validated snapshot reuses its Stripe Session.
    const digest = createHash('sha256').update(JSON.stringify({ user: user.id, requestId, params })).digest('hex');
    const session = await stripe.checkout.sessions.create(params, { idempotencyKey: 'checkout-test-' + digest });
    if (session.livemode || !sessionIdSchema.safeParse(session.id).success || !validCheckoutUrl(session.url)) return { ok: false, error: 'unavailable' };
    // Holds the quantities until the session expires; two buyers cannot both get the last unit.
    // Without a hold the session is closed at once, so it can never be paid.
    const hold = await reserveStock(session.id, stockItems(cart.lines), expiresAt);
    if (!hold.ok || !hold.value) {
      await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
      return { ok: false, error: hold.ok ? 'stock' : 'unavailable' };
    }
    return { ok: true, url: session.url, sessionId: session.id };
  } catch { return { ok: false, error: 'unavailable' }; }
}
