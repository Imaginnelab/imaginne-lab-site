import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ calls: [] as { name: string; args: Record<string, unknown> }[], error: null as unknown, throws: false }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  rpc(name: string, args: Record<string, unknown>) {
    if (state.throws) throw new Error('offline');
    state.calls.push({ name, args });
    return { abortSignal: async () => ({ data: null, error: state.error }) };
  },
}) }));
import { logAdminAction } from './audit';
import { noteSecurityEvent } from './events';
import { serverToken } from './server-token';

beforeEach(() => { Object.assign(state, { calls: [], error: null, throws: false }); vi.unstubAllEnvs(); });

test('the server token is sent only when configured', () => {
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', '');
  expect(serverToken()).toEqual({});
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', 'server-token');
  expect(serverToken()).toEqual({ p_token: 'server-token' });
});

test('security events carry the server token; the audit trail never names its actor', async () => {
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', 'server-token');
  await noteSecurityEvent('login_throttled');
  expect(await logAdminAction('order_status', 'cs_test_' + 'x'.repeat(300), { from: 'paid', to: 'shipped' })).toBe(true);
  expect(state.calls).toEqual([
    { name: 'note_security_event', args: { p_kind: 'login_throttled', p_details: {}, p_token: 'server-token' } },
    // The database takes the actor from the session: the server cannot write someone else's name.
    { name: 'log_admin_action', args: { p_action: 'order_status', p_target: ('cs_test_' + 'x'.repeat(300)).slice(0, 200), p_details: { from: 'paid', to: 'shipped' } } },
  ]);
});

test('failures are reported by the audit and never thrown by either', async () => {
  state.error = { code: '42501' };
  expect(await logAdminAction('maintenance')).toBe(false);
  state.throws = true;
  await expect(noteSecurityEvent('refund')).resolves.toBeUndefined();
  expect(await logAdminAction('maintenance')).toBe(false);
});
