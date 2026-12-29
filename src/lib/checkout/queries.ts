import 'server-only';
import { getCurrentUser } from '@/lib/dal';
import { sessionIdSchema } from './schema';
import { checkoutSettings, stripeClient, CHECKOUT_SOURCE } from './stripe';
import { paymentStatus, type PaymentStatus } from './status';
import { cartSchema } from '@/lib/products/input';
import type { CartPurchase } from '@/lib/cart/state';

export type CheckoutReceipt = { status: PaymentStatus; amountCents: number | null; taxCents: number; shippingCents: number; cartPurchase: CartPurchase | null };

// A return URL is never proof of payment. Read Stripe and check the verified cookie identity.
export async function getCheckoutReceipt(id: unknown): Promise<CheckoutReceipt | null> {
  if (!sessionIdSchema.safeParse(id).success) return null;
  try {
    const user = await getCurrentUser();
    const settings = checkoutSettings();
    if (!user || !settings) return null;
    const stripe = stripeClient(settings);
    const session = await stripe.checkout.sessions.retrieve(id as string);
    if (session.livemode || session.mode !== 'payment' || session.client_reference_id !== user.id || session.metadata?.source !== CHECKOUT_SOURCE || session.currency !== 'cad') return null;
    const status = paymentStatus(session);
    let cartPurchase: CartPurchase | null = null;
    if (status === 'paid') {
      try {
        const items = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100, expand: ['data.price.product'] });
        const parsed = cartSchema.safeParse(items.data.map((line) => {
          const product = line.price?.product;
          const metadata = typeof product === 'object' && product && !product.deleted ? product.metadata : null;
          return { id: metadata?.product_id, quantity: line.quantity, colorId: metadata?.color_id === '' ? null : metadata?.color_id ?? 'unknown',
            ...(metadata?.custom_filaments ? { filaments: metadata.custom_filaments.split(','),
              ...(metadata.custom_note ? { note: metadata.custom_note } : {}) } : {}) };
        }));
        if (!items.has_more && parsed.success && parsed.data.length) cartPurchase = { id: session.id, lines: parsed.data };
      } catch { /* Payment is confirmed even if optional cart cleanup is unavailable. */ }
    }
    return { status, amountCents: session.amount_total, cartPurchase,
      taxCents: session.total_details?.amount_tax ?? 0, shippingCents: session.total_details?.amount_shipping ?? 0 };
  } catch { return null; }
}
