import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ verify: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { verifyOtp: (...args: unknown[]) => state.verify(...args) } }) }));
import { GET } from './route';

const TOKEN = 'pkce_' + 'a'.repeat(56);
const call = (query: string) => GET(new Request('https://www.imaginnelab.com/api/auth/confirm/?' + query));
beforeEach(() => { state.verify.mockReset().mockResolvedValue({ error: null }); });

test('a confirmed address and a reset link land on their pages, in the e-mail language', async () => {
  let response = await call(`token_hash=${TOKEN}&type=email&lang=pt`);
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe('https://www.imaginnelab.com/pt/account/confirmed/');
  expect(state.verify).toHaveBeenCalledWith({ type: 'email', token_hash: TOKEN });
  response = await call(`token_hash=${TOKEN}&type=recovery&lang=en`);
  expect(response.headers.get('location')).toBe('https://www.imaginnelab.com/account/password/');
});

test('bad, used or expired links never reach another site and say the link is invalid', async () => {
  for (const query of ['type=email', `token_hash=${TOKEN}&type=magiclink`, `token_hash=${TOKEN}&type=toString`, `token_hash=x'&type=email`,
    `token_hash=${TOKEN}&type=email&lang=https://evil.example`]) {
    const response = await call(query);
    if (query.includes('evil')) { expect(response.headers.get('location')).toBe('https://www.imaginnelab.com/account/confirmed/'); continue; }
    expect(response.headers.get('location')).toBe('https://www.imaginnelab.com/account/confirmed/?invalid=1');
  }
  state.verify.mockResolvedValue({ error: { code: 'otp_expired' } });
  expect((await call(`token_hash=${TOKEN}&type=email&lang=fr`)).headers.get('location')).toBe('https://www.imaginnelab.com/fr/account/confirmed/?invalid=1');
});
