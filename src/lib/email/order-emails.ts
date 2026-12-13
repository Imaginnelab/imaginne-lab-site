import 'server-only';
import type Stripe from 'stripe';
import type { Locale } from '@/i18n/config';
import { getEmailDictionary } from '@/i18n/email-dictionaries';
import { getOrderDictionary } from '@/i18n/order-dictionaries';
import { checkoutSettings } from '@/lib/checkout/stripe';
import type { FulfillmentStatus } from '@/lib/orders/model';
import { orderDetail } from '@/lib/orders/queries';
import { createReceiptPdf } from '@/lib/orders/receipt';
import { noteSecurityEvent } from '@/lib/security/events';
import { sendEmail, validRecipient, type EmailResult } from './send';
import { renderOrderEmail, type OrderEmailKind } from './order-templates';

// Sends the order e-mails to the buyer: payment confirmed (with the PDF receipt), each new
// stage set by the studio, and refunds. Only to the e-mail Stripe has for that purchase, in the
// language the purchase was made in. Every send carries an idempotency key, so a retried
// webhook or a double click never sends the same e-mail twice.
type Reader = Pick<Stripe, 'checkout'> & Partial<Pick<Stripe, 'paymentIntents'>>;
const PRODUCTION_ORIGIN = 'https://www.imaginnelab.com';

export function sessionLocale(session: Pick<Stripe.Checkout.Session, 'locale'>): Locale {
  const value = session.locale ?? '';
  return value.startsWith('pt') ? 'pt' : value.startsWith('fr') ? 'fr' : 'en';
}

const recipient = (session: Stripe.Checkout.Session) => session.customer_details?.email ?? session.customer_email ?? null;

// Why an e-mail did not go out, as the admin dashboard shows it. Never the buyer's address.
const REASONS: Record<Exclude<EmailResult, 'sent'>, string> = { limited: 'limit', retry: 'error', failed: 'rejected', skipped: 'not_configured' };
const emailName = (email: OrderEmailKind) => email.kind === 'status' ? 'order_' + email.status : email.kind === 'paid' ? 'order_paid' : 'order_refund';

async function deliver(stripe: Reader, session: Stripe.Checkout.Session, email: OrderEmailKind, key: string): Promise<EmailResult> {
  const result = await attempt(stripe, session, email, key);
  if (result.outcome !== 'sent') {
    await noteSecurityEvent('email_unsent', { email: emailName(email), reason: result.reason ?? REASONS[result.outcome], order: session.id.slice(0, 80) });
  }
  return result.outcome;
}

async function attempt(stripe: Reader, session: Stripe.Checkout.Session, email: OrderEmailKind, key: string): Promise<{ outcome: EmailResult; reason?: string }> {
  if (!process.env.RESEND_API_KEY) return { outcome: 'skipped' };
  const to = recipient(session);
  if (!validRecipient(to)) return { outcome: 'failed', reason: 'no_address' };
  const detail = await orderDetail(stripe, session, email.kind === 'paid');
  if (!detail.ok) return { outcome: 'retry', reason: 'order_unreadable' };
  const locale = sessionLocale(session);
  const copy = await getEmailDictionary(locale);
  const origin = checkoutSettings()?.origin ?? PRODUCTION_ORIGIN;
  const rendered = renderOrderEmail(email, detail.order, locale, copy, origin);
  const attachments = [];
  if (email.kind === 'paid') {
    try {
      const receipt = await createReceiptPdf(detail.order, locale, (await getOrderDictionary(locale)).receipt);
      attachments.push({ filename: 'receipt-IMG-' + detail.order.number + '.pdf', content: receipt });
    } catch { /* The e-mail still goes; the receipt stays available on the order page. */ }
  }
  return { outcome: await sendEmail({ to, ...rendered, attachments, idempotencyKey: key }) };
}

// After the webhook records the payment. Marked on the order once sent, so later deliveries of
// the same event (Stripe retries for days) do not send it again.
export async function sendOrderPaidEmail(stripe: Reader, session: Stripe.Checkout.Session): Promise<EmailResult> {
  if (session.metadata?.order_email_paid === '1') return 'sent';
  try {
    const result = await deliver(stripe, session, { kind: 'paid' }, 'order-paid-' + session.id);
    if (result === 'sent') {
      await stripe.checkout.sessions.update(session.id, { metadata: { order_email_paid: '1' } }, { idempotencyKey: 'order-email-paid-' + session.id });
    }
    return result;
  } catch { return 'retry'; }
}

export async function sendOrderStatusEmail(stripe: Reader, sessionId: string, status: FulfillmentStatus): Promise<EmailResult> {
  if (status === 'confirmed') return 'skipped';
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    return await deliver(stripe, session, { kind: 'status', status }, 'order-status-' + sessionId + '-' + status);
  } catch {
    await noteSecurityEvent('email_unsent', { email: 'order_' + status, reason: 'error', order: sessionId.slice(0, 80) });
    return 'retry';
  }
}

export async function sendOrderRefundEmail(stripe: Reader, session: Stripe.Checkout.Session, amountCents: number, refundedTotal: number): Promise<EmailResult> {
  if (!(amountCents > 0)) return 'skipped';
  try {
    return await deliver(stripe, session, { kind: 'refund', amountCents, refundedCents: refundedTotal }, 'order-refund-' + session.id + '-' + refundedTotal);
  } catch { return 'retry'; }
}
