import { checkoutSettings, stripeClient } from '@/lib/checkout/stripe';
import { handleStoreEvent } from '@/lib/checkout/fulfillment';
import { noteSecurityEvent } from '@/lib/security/events';
import type Stripe from 'stripe';

export const runtime = 'nodejs';
const MAX_EVENT_BYTES = 256_000;

export async function POST(request: Request): Promise<Response> {
  const settings = checkoutSettings();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!settings || !secret?.startsWith('whsec_')) return new Response('Test webhook not configured', { status: 503 });
  const signature = request.headers.get('stripe-signature');
  if (!signature || !request.body) return new Response('Invalid event', { status: 400 });
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_EVENT_BYTES) { await reader.cancel(); return new Response('Event too large', { status: 413 }); }
    chunks.push(value);
  }
  let event: Stripe.Event;
  const stripe = stripeClient(settings);
  try { event = stripe.webhooks.constructEvent(Buffer.concat(chunks), signature, secret); }
  catch { return new Response('Invalid event', { status: 400 }); }
  // Signed, but from the live account: this store only runs in test mode for now.
  if (event.livemode) {
    await noteSecurityEvent('webhook_rejected', { type: event.type.slice(0, 60), reason: 'livemode' });
    return new Response('Only test events are accepted', { status: 400 });
  }
  const answer = await handleStoreEvent(stripe, event);
  return Response.json(answer.body, { status: answer.status });
}
