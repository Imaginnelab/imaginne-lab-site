import { createHash } from 'node:crypto';
import { expect, test, vi } from 'vitest';

// The breached-password check against a simulated range API: nothing here leaves the machine.
vi.mock('server-only', () => ({}));
import { passwordExposed } from './pwned';

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex').toUpperCase();
const PASSWORD = 'correct horse battery staple';
const answer = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));

test('only the first five characters of the hash leave the server, with padding requested', async () => {
  const fetcher = answer('');
  await passwordExposed(PASSWORD, fetcher as unknown as typeof fetch);
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('https://api.pwnedpasswords.com/range/' + sha1(PASSWORD).slice(0, 5));
  expect(url).not.toContain(sha1(PASSWORD).slice(5));
  expect(init.headers).toMatchObject({ 'Add-Padding': 'true' });
  expect(JSON.stringify(init)).not.toContain(PASSWORD);
});

test('a suffix listed with a real count is exposed; padding and other suffixes are not', async () => {
  const suffix = sha1(PASSWORD).slice(5);
  expect(await passwordExposed(PASSWORD, answer('0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n' + suffix + ':42\r\n') as unknown as typeof fetch)).toBe(true);
  expect(await passwordExposed(PASSWORD, answer(suffix.toLowerCase() + ':1') as unknown as typeof fetch)).toBe(true);
  expect(await passwordExposed(PASSWORD, answer(suffix + ':0\r\n') as unknown as typeof fetch)).toBe(false);
  expect(await passwordExposed(PASSWORD, answer('0018A45C4D1DEF81644B54AB7F969B88D65:3') as unknown as typeof fetch)).toBe(false);
});

test('when the service fails or is slow, sign-up is not blocked (fail open)', async () => {
  expect(await passwordExposed(PASSWORD, answer(sha1(PASSWORD).slice(5) + ':9', 503) as unknown as typeof fetch)).toBe(false);
  expect(await passwordExposed(PASSWORD, vi.fn(async () => { throw new Error('timeout'); }) as unknown as typeof fetch)).toBe(false);
});
