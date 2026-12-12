import { beforeEach, expect, test, vi } from 'vitest';

// Sign-in against a simulated auth server and counter: nothing here reaches Supabase.
const state = vi.hoisted(() => ({
  rpc: [] as { name: string; args: Record<string, unknown> }[],
  allowed: true as boolean, rpcError: null as unknown, rpcThrows: false,
  signIn: vi.fn(), ip: '203.0.113.7', events: [] as unknown[][],
}));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async (...args: unknown[]) => { state.events.push(args); } }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => {} }));
vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => (name === 'x-real-ip' ? state.ip : null) }) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { signInWithPassword: (...args: unknown[]) => state.signIn(...args) },
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (state.rpcThrows) throw new Error('offline');
      state.rpc.push({ name, args });
      return name === 'login_allowed' ? { data: state.allowed, error: state.rpcError } : { data: null, error: state.rpcError };
    },
  }),
}));
import { signIn } from './actions';

const form = (email: string, password: string) => { const data = new FormData(); data.set('email', email); data.set('password', password); return data; };
const names = () => state.rpc.map((call) => call.name);

beforeEach(() => {
  Object.assign(state, { rpc: [], allowed: true, rpcError: null, rpcThrows: false, ip: '203.0.113.7', events: [] });
  state.signIn.mockReset().mockResolvedValue({ error: null });
});

test('a correct password signs in and forgets earlier failures of this pair', async () => {
  expect(await signIn(form('Cliente@Example.com', 'right-password'))).toEqual({ ok: true });
  expect(names()).toEqual(['login_allowed', 'clear_login_failures']);
  // Hashes only: neither the e-mail nor the address is sent anywhere.
  const sent = JSON.stringify(state.rpc);
  expect(sent).not.toContain('example.com');
  expect(sent).not.toContain('203.0.113.7');
  expect(state.rpc[0].args.p_pair).toMatch(/^[0-9a-f]{64}$/);
});

test('a wrong password is counted, with the same answer as an unknown e-mail', async () => {
  state.signIn.mockResolvedValue({ error: { code: 'invalid_credentials' } });
  expect(await signIn(form('cliente@example.com', 'wrong'))).toMatchObject({ ok: false, message: 'credentials' });
  expect(names()).toEqual(['login_allowed', 'note_login_failure']);
  expect(state.events).toEqual([]);
});

test('over the limit the password is never tried', async () => {
  state.allowed = false;
  expect(await signIn(form('cliente@example.com', 'any'))).toMatchObject({ ok: false, message: 'rate' });
  expect(state.signIn).not.toHaveBeenCalled();
  expect(names()).toEqual(['login_allowed']);
  // The block is reported to administrators, without the e-mail or the address.
  expect(state.events).toEqual([['login_throttled']]);
});

test('the same e-mail from another address has its own counter (no lockout by strangers)', async () => {
  await signIn(form('cliente@example.com', 'x'));
  state.ip = '198.51.100.9';
  await signIn(form('CLIENTE@example.com ', 'x'));
  const [first, second] = state.rpc.filter((call) => call.name === 'login_allowed');
  expect(first.args.p_pair).not.toBe(second.args.p_pair);
  expect(first.args.p_ip).not.toBe(second.args.p_ip);
});

test('the counter being unavailable never blocks a legitimate sign-in', async () => {
  state.rpcThrows = true;
  expect(await signIn(form('cliente@example.com', 'right-password'))).toEqual({ ok: true });
  state.rpcThrows = false; state.rpcError = { code: 'PGRST202' }; state.allowed = false;
  expect(await signIn(form('cliente@example.com', 'right-password'))).toEqual({ ok: true });
});

test('throttling by the auth server and malformed input are not counted as password failures', async () => {
  state.signIn.mockResolvedValue({ error: { code: 'over_request_rate_limit' } });
  expect(await signIn(form('cliente@example.com', 'x'))).toMatchObject({ message: 'rate' });
  expect(names()).not.toContain('note_login_failure');
  state.rpc = [];
  expect(await signIn(form('not-an-email', 'x'))).toMatchObject({ message: 'credentials' });
  expect(state.rpc).toEqual([]);
});

test('the server token is sent only when configured', async () => {
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', 'server-only-token');
  await signIn(form('cliente@example.com', 'right-password'));
  expect(state.rpc.every((call) => call.args.p_token === 'server-only-token')).toBe(true);
  vi.unstubAllEnvs();
});
