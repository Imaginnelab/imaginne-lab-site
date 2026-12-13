import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/checkout/stripe', () => ({ isolatedCheckoutBackend: () => false }));
import { sendEmail, validRecipient } from './send';

const message = { to: 'cliente@example.com', subject: 'Pedido\r\nBcc: x@y.z', html: '<p>Oi</p>', text: 'Oi', idempotencyKey: 'order-paid-cs_test_1',
  attachments: [{ filename: 'receipt.pdf', content: Buffer.from('%PDF') }] };
const fetchMock = vi.fn();
beforeEach(() => { vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset(); vi.stubEnv('RESEND_API_KEY', 're_isolated_key_123'); });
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

test("when the plan quota is used up, Resend's refusal is reported as limited (never retried as an outage)", async () => {
  for (const name of ['daily_quota_exceeded', 'monthly_quota_exceeded']) {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: 429, name, message: 'quota' }), { status: 429 }));
    expect(await sendEmail(message)).toBe('limited');
  }
  // A plain rate limit (too many requests per second) is only worth a retry.
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: 429, name: 'rate_limit_exceeded' }), { status: 429 }));
  expect(await sendEmail(message)).toBe('retry');
});
