import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const budget = vi.hoisted(() => ({ allowed: true as boolean, calls: [] as Record<string, unknown>[], fails: false }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/checkout/stripe', () => ({ isolatedCheckoutBackend: () => false }));
vi.mock('@/lib/security/server-token', () => ({ serverToken: () => ({ p_token: 'server-token' }) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc: (name: string, args: Record<string, unknown>) => {
  budget.calls.push({ name, ...args });
  const answer = Promise.resolve(budget.fails ? { data: null, error: { code: '42501' } } : { data: budget.allowed, error: null });
  return { abortSignal: () => answer };
} }) }));
import { sendEmail, validRecipient } from './send';

const message = { to: 'cliente@example.com', subject: 'Pedido\r\nBcc: x@y.z', html: '<p>Oi</p>', text: 'Oi', idempotencyKey: 'order-paid-cs_test_1',
  attachments: [{ filename: 'receipt.pdf', content: Buffer.from('%PDF') }] };
const fetchMock = vi.fn();
beforeEach(() => { vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset(); vi.stubEnv('RESEND_API_KEY', 're_isolated_key_123'); Object.assign(budget, { allowed: true, calls: [], fails: false }); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

test('without a key nothing is sent', async () => {
  vi.stubEnv('RESEND_API_KEY', '');
  expect(await sendEmail(message)).toBe('skipped');
  expect(fetchMock).not.toHaveBeenCalled();
});

test('sends one message to Resend, from the store, with the idempotency key and the attachment', async () => {
  fetchMock.mockResolvedValue(new Response('{"id":"1"}', { status: 200 }));
  expect(await sendEmail(message)).toBe('sent');
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://api.resend.com/emails');
  expect(init.headers).toMatchObject({ Authorization: 'Bearer re_isolated_key_123', 'Idempotency-Key': 'order-paid-cs_test_1' });
  expect(init.redirect).toBe('error');
  const body = JSON.parse(init.body);
  expect(body).toMatchObject({ from: 'Imaginne Lab <pedidos@imaginnelab.com>', to: ['cliente@example.com'], reply_to: 'imaginnelab@gmail.com', subject: 'Pedido Bcc: x@y.z' });
  expect(body.attachments).toEqual([{ filename: 'receipt.pdf', content: Buffer.from('%PDF').toString('base64') }]);
});

test('outages and rate limits are retried, refused messages are not', async () => {
  for (const [status, result] of [[429, 'retry'], [503, 'retry'], [422, 'failed'], [401, 'failed'], [409, 'sent']] as const) {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status }));
    expect(await sendEmail(message)).toBe(result);
  }
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  expect(await sendEmail(message)).toBe('retry');
});

test('only plain addresses are accepted as recipients', async () => {
  expect(validRecipient('a.b+c@example.co')).toBe(true);
  for (const bad of ['', 'x', 'a@b', 'Name <a@b.com>', 'a@b.com, c@d.com', 'a b@c.com', null, 'a@b.com\r\n']) expect(validRecipient(bad)).toBe(false);
  expect(await sendEmail({ ...message, to: 'a@b.com, c@d.com' })).toBe('failed');
  expect(fetchMock).not.toHaveBeenCalled();
});

test('every send takes a slot of the daily and monthly budget first; when it is used up, or unknown, nothing is sent', async () => {
  fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
  expect(await sendEmail(message)).toBe('sent');
  expect(budget.calls).toEqual([{ name: 'take_email_slot', p_daily: 30, p_monthly: 800, p_token: 'server-token' }]);
  budget.allowed = false;
  expect(await sendEmail(message)).toBe('limited');
  budget.allowed = true; budget.fails = true;
  expect(await sendEmail(message)).toBe('limited');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
