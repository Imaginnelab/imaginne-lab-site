import 'server-only';
import { isolatedCheckoutBackend } from '@/lib/checkout/stripe';
import { createClient } from '@/lib/supabase/server';
import { serverToken } from '@/lib/security/server-token';

// The store's own e-mails (orders) go out through the Resend API. The account e-mails (confirm
// the address, reset the password, second factor) are sent by Supabase Auth over Resend's SMTP:
// they never pass through here. The key lives only in the server environment (RESEND_API_KEY,
// a sending-only key for imaginnelab.com); without it nothing is sent and the store goes on.
const API_URL = 'https://api.resend.com/emails';
export const ORDER_SENDER = 'Imaginne Lab <pedidos@imaginnelab.com>';
export const ORDER_REPLY_TO = 'imaginnelab@gmail.com';
const MAX_ATTACHMENT_BYTES = 5_000_000;

// Resend's free plan allows 100 e-mails a day and 3,000 a month, shared with the account e-mails
// (Supabase Auth: at most 2 an hour, 48 a day). Order e-mails stay far below: at most 30 in any
// 24 hours and 800 in any 30 days, counted by the database (supabase/migrations/20261216_email_budget.sql).
export const ORDER_EMAILS_PER_DAY = 30;
export const ORDER_EMAILS_PER_MONTH = 800;

export type EmailAttachment = { filename: string; content: Buffer };
export type EmailMessage = {
  to: string; subject: string; html: string; text: string;
  // Resend keeps it for 24 hours: a retried webhook or action never sends the same e-mail twice.
  idempotencyKey: string;
  attachments?: EmailAttachment[];
};
// sent: accepted by Resend. skipped: e-mail is not configured here. retry: worth trying again
// later (network, rate limit, outage). failed: Resend refused the message itself. limited: the
// store's own budget is used up for now (or could not be checked): nothing was sent.
export type EmailResult = 'sent' | 'skipped' | 'retry' | 'failed' | 'limited';

// One slot of the budget, taken before each send (a failed send still counts: the safe side).
async function takeEmailSlot(): Promise<boolean> {
  try {
    const supabase = await createClient();
    const client = supabase as unknown as { rpc(fn: string, params: Record<string, unknown>): { abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }> } };
    const { data, error } = await client.rpc('take_email_slot', { p_daily: ORDER_EMAILS_PER_DAY, p_monthly: ORDER_EMAILS_PER_MONTH, ...serverToken() })
      .abortSignal(AbortSignal.timeout(8_000));
    return !error && data === true;
  } catch { return false; }
}

const ADDRESS = /^[^\s@<>()",;:\\[\]]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}$/;
export const validRecipient = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && ADDRESS.test(value);

function endpoint(): string {
  // The isolated test suite answers on its own fake backend; anywhere else, only Resend.
  return isolatedCheckoutBackend() ? 'http://127.0.0.1:4312/resend/emails' : API_URL;
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !/^re_[A-Za-z0-9_]{8,200}$/.test(key)) return 'skipped';
  if (!validRecipient(message.to)) return 'failed';
  if (!(await takeEmailSlot())) return 'limited';
  const attachments = (message.attachments ?? []).filter((file) => file.content.length <= MAX_ATTACHMENT_BYTES);
  const body = {
    from: ORDER_SENDER, to: [message.to], reply_to: ORDER_REPLY_TO,
    subject: message.subject.replace(/[\r\n]+/g, ' ').slice(0, 250), html: message.html, text: message.text,
    ...(attachments.length ? { attachments: attachments.map((file) => ({ filename: file.filename, content: file.content.toString('base64') })) } : {}),
  };
  try {
    const response = await fetch(endpoint(), {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': message.idempotencyKey.slice(0, 256) },
      body: JSON.stringify(body),
    });
    if (response.ok) return 'sent';
    // 409: the same key is still being processed, or was used with another body. Either way the
    // first send stands.
    if (response.status === 409) return 'sent';
    return response.status === 429 || response.status >= 500 ? 'retry' : 'failed';
  } catch {
    return 'retry';
  }
}
