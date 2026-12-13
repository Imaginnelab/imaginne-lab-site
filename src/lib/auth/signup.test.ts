import { beforeEach, expect, test, vi } from 'vitest';

// Sign-up with the breached-password check simulated: nothing here reaches Supabase or HIBP.
const state = vi.hoisted(() => ({ exposed: false, signUp: vi.fn(), events: [] as unknown[][] }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => {} }));
vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => (name === 'host' ? 'www.imaginnelab.com' : null) }) }));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async (...args: unknown[]) => { state.events.push(args); } }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { signUp: (...args: unknown[]) => state.signUp(...args), signOut: async () => ({}) } }) }));
vi.mock('./pwned', () => ({ passwordExposed: async () => state.exposed }));
import { signUp } from './actions';

const PASSWORD = 'correct horse battery staple';
beforeEach(() => { state.exposed = false; state.events = []; state.signUp.mockReset().mockResolvedValue({ data: { session: null, user: {} }, error: null }); });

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

test('a confirmation e-mail the auth server could not send is logged for the admin dashboard', async () => {
  // Supabase answers 500 when its SMTP server (Resend) refuses the message, e.g. the day's quota is used up.
  state.signUp.mockResolvedValue({ data: { session: null, user: null }, error: { code: 'unexpected_failure', status: 500, message: 'Error sending confirmation email' } });
  expect(await signUp(form(PASSWORD))).toEqual({ ok: false, message: 'serverError', email: 'ana@example.test' });
  expect(state.events).toEqual([['email_unsent', { email: 'signup_confirmation', reason: 'send_failed' }]]);
  // The auth server's own hourly ceiling.
  state.events = [];
  state.signUp.mockResolvedValue({ data: { session: null, user: null }, error: { code: 'over_email_send_rate_limit', status: 429 } });
  expect(await signUp(form(PASSWORD))).toMatchObject({ ok: false, message: 'emailRate' });
  expect(state.events).toEqual([['email_unsent', { email: 'signup_confirmation', reason: 'limit' }]]);
  // A refused password is not an e-mail problem.
  state.events = [];
  state.signUp.mockResolvedValue({ data: { session: null, user: null }, error: { code: 'weak_password', status: 422 } });
  await signUp(form(PASSWORD));
  expect(state.events).toEqual([]);
});
