import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ answer: { data: true, error: null } as { data: unknown; error: unknown }, throws: false, calls: [] as unknown[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    if (state.throws) throw new Error('offline');
    return { rpc: (name: string, args: unknown) => { state.calls.push([name, args]); return { abortSignal: async () => state.answer }; } };
  },
}));
import { takeActionSlot } from './rate-limit';

beforeEach(() => { Object.assign(state, { answer: { data: true, error: null }, throws: false, calls: [] }); });

test('asks the database for a slot of the named action only', async () => {
  expect(await takeActionSlot('checkout')).toBe(true);
  expect(state.calls).toEqual([['take_action_slot', { p_action: 'checkout' }]]);
});

test('a refusal, an error, a missing function or an outage all mean no', async () => {
  for (const answer of [{ data: false, error: null }, { data: null, error: { code: 'PGRST202' } }, { data: 'true', error: null }]) {
    state.answer = answer;
    expect(await takeActionSlot('shipping_quote'), JSON.stringify(answer)).toBe(false);
  }
  state.throws = true;
  expect(await takeActionSlot('checkout')).toBe(false);
});
