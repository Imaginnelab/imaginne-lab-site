import { beforeEach, expect, test, vi } from 'vitest';

// The MFA step against a simulated auth server: nothing here reaches Supabase.
const FACTOR = '50000000-0000-4000-8000-000000000001';
const OLD = '50000000-0000-4000-8000-000000000002';
const state = vi.hoisted(() => ({
  pending: true, slot: true,
  factors: { totp: [] as { id: string; status: string }[], all: [] as { id: string; status: string; factor_type: string }[] },
  listError: null as unknown, enrollError: null as unknown, verifyError: null as { status?: number } | null,
  calls: [] as unknown[][], audit: [] as unknown[][], events: [] as unknown[][],
}));
vi.mock('@/lib/dal', () => ({ getPendingAdmin: async () => (state.pending ? { id: 'admin' } : null) }));
vi.mock('@/lib/rate-limit', () => ({ takeActionSlot: async (action: string) => { state.calls.push(['slot', action]); return state.slot; } }));
vi.mock('@/lib/security/audit', () => ({ logAdminAction: async (...args: unknown[]) => { state.audit.push(args.slice(0, 2)); if (!args[3]) throw new Error('no session client'); return true; } }));
vi.mock('@/lib/security/events', () => ({ noteSecurityEvent: async (...args: unknown[]) => { state.events.push(args); } }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { mfa: {
  listFactors: async () => ({ data: state.listError ? null : state.factors, error: state.listError }),
  unenroll: async (args: unknown) => { state.calls.push(['unenroll', args]); return { error: null }; },
  enroll: async (args: unknown) => { state.calls.push(['enroll', args]); return state.enrollError ? { data: null, error: state.enrollError }
    : { data: { id: FACTOR, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg"/>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://x' } }, error: null }; },
  challengeAndVerify: async (args: unknown) => { state.calls.push(['verify', args]); return { data: null, error: state.verifyError }; },
} } }) }));
import { startMfa, verifyMfa } from './mfa';

beforeEach(() => {
  Object.assign(state, { pending: true, slot: true, factors: { totp: [], all: [] }, listError: null, enrollError: null, verifyError: null, calls: [], audit: [], events: [] });
});

test('only an administrator still at the first factor may start or verify', async () => {
  state.pending = false;
  expect(await startMfa()).toEqual({ ok: false, error: 'forbidden' });
  expect(await verifyMfa({ factorId: FACTOR, code: '123456' })).toEqual({ ok: false, error: 'forbidden' });
  expect(state.calls).toEqual([]);
});

test('a first visit enrolls a new authenticator after removing unfinished ones', async () => {
  state.factors = { totp: [], all: [{ id: OLD, status: 'unverified', factor_type: 'totp' }] };
  const start = await startMfa();
  expect(start).toMatchObject({ ok: true, mode: 'enroll', factorId: FACTOR, secret: 'JBSWY3DPEHPK3PXP' });
  expect(start.ok && start.mode === 'enroll' && start.qr.startsWith('data:image/svg+xml;utf-8,<svg')).toBe(true);
  expect(state.calls.map((call) => call[0])).toEqual(['unenroll', 'enroll']);
  expect(state.calls[0][1]).toEqual({ factorId: OLD });
});

test('an administrator with an authenticator is only asked for the code', async () => {
  state.factors = { totp: [{ id: FACTOR, status: 'verified' }], all: [{ id: FACTOR, status: 'verified', factor_type: 'totp' }] };
  expect(await startMfa()).toEqual({ ok: true, mode: 'verify', factorId: FACTOR });
  expect(state.calls).toEqual([]);
});

test('a correct code finishes; a new authenticator is audited and reported', async () => {
  state.factors = { totp: [], all: [{ id: FACTOR, status: 'unverified', factor_type: 'totp' }] };
  expect(await verifyMfa({ factorId: FACTOR, code: '123456' })).toEqual({ ok: true });
  expect(state.calls).toEqual([['slot', 'mfa_verify'], ['verify', { factorId: FACTOR, code: '123456' }]]);
  expect(state.audit).toEqual([['mfa_enrolled', FACTOR]]);
  expect(state.events).toEqual([['mfa_enrolled']]);
  state.factors = { totp: [{ id: FACTOR, status: 'verified' }], all: [{ id: FACTOR, status: 'verified', factor_type: 'totp' }] };
  state.audit = []; state.events = [];
  expect(await verifyMfa({ factorId: FACTOR, code: '654321' })).toEqual({ ok: true });
  expect(state.audit).toEqual([]);
});

test('wrong, malformed or foreign codes and factors are refused', async () => {
  state.factors = { totp: [{ id: FACTOR, status: 'verified' }], all: [{ id: FACTOR, status: 'verified', factor_type: 'totp' }] };
  state.verifyError = { status: 422 };
  expect(await verifyMfa({ factorId: FACTOR, code: '000000' })).toEqual({ ok: false, error: 'invalid' });
  state.verifyError = null;
  for (const input of [{ factorId: FACTOR, code: '12345' }, { factorId: FACTOR, code: '1234567' }, { factorId: FACTOR, code: '12a456' },
    { factorId: 'not-a-uuid', code: '123456' }, { factorId: FACTOR, code: '123456', extra: true }, null, 'x']) {
    expect(await verifyMfa(input)).toEqual({ ok: false, error: 'invalid' });
  }
  // A factor that belongs to someone else is not in this account's list.
  expect(await verifyMfa({ factorId: OLD, code: '123456' })).toEqual({ ok: false, error: 'invalid' });
  expect(state.calls.filter((call) => call[0] === 'verify')).toHaveLength(1);
  expect(state.audit).toEqual([]);
});

test('the per-account limit and the auth server limit both stop guessing', async () => {
  state.slot = false;
  expect(await verifyMfa({ factorId: FACTOR, code: '123456' })).toEqual({ ok: false, error: 'rate' });
  expect(state.calls).toEqual([['slot', 'mfa_verify']]);
  state.slot = true;
  state.factors = { totp: [{ id: FACTOR, status: 'verified' }], all: [{ id: FACTOR, status: 'verified', factor_type: 'totp' }] };
  state.verifyError = { status: 429 };
  expect(await verifyMfa({ factorId: FACTOR, code: '123456' })).toEqual({ ok: false, error: 'rate' });
});

test('auth server failures are reported as unavailable, never as success', async () => {
  state.listError = { message: 'down' };
  expect(await startMfa()).toEqual({ ok: false, error: 'unavailable' });
  state.listError = null; state.enrollError = { message: 'down' };
  expect(await startMfa()).toEqual({ ok: false, error: 'unavailable' });
});
