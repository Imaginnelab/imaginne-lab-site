import { beforeEach, expect, test, vi } from 'vitest';

// Sign-up with the breached-password check simulated: nothing here reaches Supabase or HIBP.
const state = vi.hoisted(() => ({ exposed: false, signUp: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => {} }));
vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => (name === 'host' ? 'www.imaginnelab.com' : null) }) }));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async () => {} }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { signUp: (...args: unknown[]) => state.signUp(...args), signOut: async () => ({}) } }) }));
vi.mock('./pwned', () => ({ passwordExposed: async () => state.exposed }));
import { signUp } from './actions';

const PASSWORD = 'correct horse battery staple';
beforeEach(() => { state.exposed = false; state.signUp.mockReset().mockResolvedValue({ data: { session: null, user: {} }, error: null }); });

const form = (password: string) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ name: 'Ana', email: 'ana@example.test', password, confirm: password, locale: 'pt' })) data.set(key, value);
  return data;
};

test('sign-up refuses a breached password before the account is created', async () => {
  state.exposed = true;
  expect(await signUp(form(PASSWORD))).toEqual({ ok: false, message: 'pwned', email: 'ana@example.test' });
  expect(state.signUp).not.toHaveBeenCalled();
  state.exposed = false;
  expect(await signUp(form(PASSWORD))).toMatchObject({ ok: true });
  expect(state.signUp).toHaveBeenCalledTimes(1);
});
