import { beforeEach, expect, test, vi } from 'vitest';

// "Forgot my password" and the new password, against a simulated auth server: nothing leaves.
const state = vi.hoisted(() => ({
  allowed: true, rpc: [] as string[], events: [] as unknown[][], slot: true, pwned: false,
  reset: vi.fn(), user: { id: 'u1' } as { id: string } | null, level: { currentLevel: 'aal1', nextLevel: 'aal1' },
  factors: [{ id: 'f1', status: 'verified' }], verify: vi.fn(), updateUser: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => {} }));
vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => ({ 'x-real-ip': '203.0.113.7', host: 'www.imaginnelab.com' })[name] ?? null }) }));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async (...args: unknown[]) => { state.events.push(args); } }));
vi.mock('./pwned', () => ({ passwordExposed: async () => state.pwned }));
vi.mock('@/lib/rate-limit', () => ({ takeActionSlot: async () => state.slot }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (name: string) => { state.rpc.push(name); return { data: name === 'login_allowed' ? state.allowed : null, error: null }; },
    auth: {
      resetPasswordForEmail: (...args: unknown[]) => state.reset(...args),
      getUser: async () => ({ data: { user: state.user } }),
      updateUser: (...args: unknown[]) => state.updateUser(...args),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: state.level }),
        listFactors: async () => ({ data: { totp: state.factors } }),
        challengeAndVerify: (...args: unknown[]) => state.verify(...args),
      },
    },
  }),
}));
import { requestPasswordReset, updatePassword } from './actions';

const form = (values: Record<string, string>) => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, value); return data; };

beforeEach(() => {
  Object.assign(state, { allowed: true, rpc: [], events: [], slot: true, pwned: false, user: { id: 'u1' }, level: { currentLevel: 'aal1', nextLevel: 'aal1' }, factors: [{ id: 'f1', status: 'verified' }] });
  state.reset.mockReset().mockResolvedValue({ error: null });
  state.verify.mockReset().mockResolvedValue({ error: null });
  state.updateUser.mockReset().mockResolvedValue({ error: null });
});

test('a reset request answers the same for any address and links back to the new password page', async () => {
  expect(await requestPasswordReset(form({ email: ' Ana@Example.com ', locale: 'pt' }))).toEqual({ ok: true, message: 'resetSent', email: 'ana@example.com' });
  expect(state.reset).toHaveBeenCalledWith('ana@example.com', { redirectTo: 'https://www.imaginnelab.com/pt/account/password/' });
  // Each request is counted, like a failed sign-in.
  expect(state.rpc).toEqual(['login_allowed', 'note_login_failure']);
  // An unknown address gets no error from the auth server, so the same answer.
  state.reset.mockResolvedValue({ error: { code: 'user_not_found' } });
  expect(await requestPasswordReset(form({ email: 'nobody@example.com', locale: 'en' }))).toMatchObject({ ok: true, message: 'resetSent' });
});

test('when the auth server is out of e-mails for the hour, the dashboard is told', async () => {
  state.reset.mockResolvedValue({ error: { code: 'over_email_send_rate_limit' } });
  expect(await requestPasswordReset(form({ email: 'ana@example.com' }))).toMatchObject({ ok: false, message: 'rate' });
  expect(state.events).toEqual([['email_unsent', { email: 'password_reset', reason: 'limit' }]]);
});

test('when the e-mail server refuses the message (quota used up), it is logged and the person is told to try later', async () => {
  state.reset.mockResolvedValue({ error: { code: 'unexpected_failure', status: 500, message: 'Error sending recovery email' } });
  expect(await requestPasswordReset(form({ email: 'ana@example.com' }))).toMatchObject({ ok: false, message: 'unavailable' });
  expect(state.events).toEqual([['email_unsent', { email: 'password_reset', reason: 'send_failed' }]]);
});

test('reset requests over the limit never reach the auth server', async () => {
  state.allowed = false;
  expect(await requestPasswordReset(form({ email: 'ana@example.com' }))).toMatchObject({ ok: false, message: 'rate' });
  expect(state.reset).not.toHaveBeenCalled();
  expect(state.events).toEqual([['login_throttled']]);
  expect(await requestPasswordReset(form({ email: 'not-an-email' }))).toMatchObject({ ok: false, message: 'invalidEmail' });
});

test('the new password is checked, and changed only with the session the e-mail link opened', async () => {
  expect(await updatePassword(form({ password: 'a-new-password', confirm: 'another' }))).toEqual({ ok: false, message: 'mismatch' });
  expect(await updatePassword(form({ password: 'short', confirm: 'short' }))).toEqual({ ok: false, message: 'weak' });
  state.pwned = true;
  expect(await updatePassword(form({ password: 'password123', confirm: 'password123' }))).toEqual({ ok: false, message: 'pwned' });
  state.pwned = false; state.user = null;
  expect(await updatePassword(form({ password: 'a-new-password', confirm: 'a-new-password' }))).toEqual({ ok: false, message: 'resetExpired' });
  state.user = { id: 'u1' };
  expect(await updatePassword(form({ password: 'a-new-password', confirm: 'a-new-password' }))).toEqual({ ok: true, message: 'passwordChanged' });
  expect(state.updateUser).toHaveBeenCalledWith({ password: 'a-new-password' });
  expect(state.verify).not.toHaveBeenCalled();
});

test('an account with a second factor gives its code before the password changes', async () => {
  state.level = { currentLevel: 'aal1', nextLevel: 'aal2' };
  expect(await updatePassword(form({ password: 'a-new-password', confirm: 'a-new-password' }))).toEqual({ ok: false, message: 'mfaCode' });
  expect(state.updateUser).not.toHaveBeenCalled();
  state.verify.mockResolvedValue({ error: { status: 422 } });
  expect(await updatePassword(form({ password: 'a-new-password', confirm: 'a-new-password', code: '123456' }))).toEqual({ ok: false, message: 'mfaInvalid' });
  expect(state.updateUser).not.toHaveBeenCalled();
  state.slot = false;
  expect(await updatePassword(form({ password: 'a-new-password', confirm: 'a-new-password', code: '123456' }))).toEqual({ ok: false, message: 'rate' });
  state.slot = true; state.verify.mockResolvedValue({ error: null });
  expect(await updatePassword(form({ password: 'a-new-password', confirm: 'a-new-password', code: '123 456' }))).toEqual({ ok: true, message: 'passwordChanged' });
  expect(state.verify).toHaveBeenLastCalledWith({ factorId: 'f1', code: '123456' });
});
