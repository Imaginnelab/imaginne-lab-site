import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: null as null | { mfa: boolean }, rpc: [] as unknown[], answer: { data: true as unknown, error: null as unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/dal', () => ({ getAdmin: async () => state.admin }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  rpc(name: string, args: unknown) { state.rpc.push([name, args]); return { abortSignal: async () => state.answer }; },
}) }));
import { setAdminMfaRequired } from './mfa-policy-actions';

beforeEach(() => { Object.assign(state, { admin: { mfa: true }, rpc: [], answer: { data: true, error: null } }); });

test('only a boolean is accepted, before anything else', async () => {
  for (const input of ['true', 1, null, undefined, { on: true }]) expect(await setAdminMfaRequired(input)).toEqual({ ok: false, code: 'invalid' });
  expect(state.rpc).toEqual([]);
});

test('only an administrator may switch it', async () => {
  state.admin = null;
  expect(await setAdminMfaRequired(false)).toEqual({ ok: false, code: 'unauthorized' });
  expect(state.rpc).toEqual([]);
});

test('turning it on needs this session to have passed the second factor; turning it off does not', async () => {
  state.admin = { mfa: false };
  expect(await setAdminMfaRequired(true)).toEqual({ ok: false, code: 'needsFactor' });
  expect(state.rpc).toEqual([]);
  state.answer = { data: false, error: null };
  expect(await setAdminMfaRequired(false)).toEqual({ ok: true, required: false });
  expect(state.rpc).toEqual([['set_admin_mfa_required', { p_on: false }]]);
});

test('the database decides last: a refusal or a failure is reported', async () => {
  expect(await setAdminMfaRequired(true)).toEqual({ ok: true, required: true });
  state.answer = { data: null, error: { code: '42501' } };
  expect(await setAdminMfaRequired(true)).toEqual({ ok: false, code: 'unauthorized' });
  state.answer = { data: null, error: { code: '57014' } };
  expect(await setAdminMfaRequired(true)).toEqual({ ok: false, code: 'failed' });
});
