import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: true as boolean, error: null as unknown, queries: [] as string[][] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/dal', () => ({ getAdmin: async () => (state.admin ? { id: 'a' } : null) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  from: (table: string) => {
    const steps = [table];
    const answer = () => ({ data: table === 'security_events' ? [{ id: 1, at: 'x', kind: 'refund', details: { amount: 5 } }]
      : [{ id: 2, at: 'y', actor: 'u', action: 'order_status', target: null, details: [] }], count: 3, error: state.error });
    const chain = {
      select: (columns: string, options?: { head?: boolean }) => { steps.push('select:' + columns + (options?.head ? ':head' : '')); return chain; },
      order: (column: string) => { steps.push('order:' + column); return chain; },
      range: (from: number, to: number) => { steps.push('range:' + from + '-' + to); state.queries.push(steps); return Promise.resolve(answer()); },
      gte: (column: string, value: string) => { steps.push('gte:' + column + ':' + value); state.queries.push(steps); return Promise.resolve(answer()); },
      // A count with no filter is awaited as it is.
      then: (resolve: (value: unknown) => void) => { state.queries.push(steps); resolve(answer()); },
    };
    return chain;
  },
}) }));
import { describeDetails, readSecurityLog, securityEventCounts } from './admin-log';

beforeEach(() => { Object.assign(state, { admin: true, error: null, queries: [] }); });

test('only an administrator at the second factor reads the log', async () => {
  state.admin = false;
  expect(await readSecurityLog()).toEqual({ ok: false, error: 'signIn' });
  expect(await securityEventCounts()).toEqual({ total: 0, recent: 0 });
  expect(state.queries).toEqual([]);
});

test('reads twenty of each a page, with the totals, and the alerts of the last 24 hours', async () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  const log = await readSecurityLog(undefined, now);
  expect(log).toEqual({ ok: true, recent: 3, eventTotal: 3, auditTotal: 3, events: [{ id: 1, at: 'x', kind: 'refund', details: { amount: 5 } }],
    audit: [{ id: 2, at: 'y', actor: 'u', action: 'order_status', target: '', details: {} }] });
  expect(state.queries).toContainEqual(['security_events', 'select:id,at,kind,details', 'order:id', 'range:0-19']);
  expect(state.queries).toContainEqual(['admin_audit', 'select:id,at,actor,action,target,details', 'order:id', 'range:0-19']);
  expect(state.queries).toContainEqual(['security_events', 'select:id:head', 'gte:at:2026-12-12T12:00:00.000Z']);
  // Each table moves through its pages on its own.
  state.queries = [];
  await readSecurityLog({ alerts: 3, activity: 2 }, now);
  expect(state.queries).toContainEqual(['security_events', 'select:id,at,kind,details', 'order:id', 'range:40-59']);
  expect(state.queries).toContainEqual(['admin_audit', 'select:id,at,actor,action,target,details', 'order:id', 'range:20-39']);
});

test('a page past the last one is told apart, so the page can send the reader back', async () => {
  state.error = { code: 'PGRST103' };
  expect(await readSecurityLog({ alerts: 9, activity: 1 })).toEqual({ ok: false, error: 'range' });
});

test('a read error is reported, never shown as an empty log', async () => {
  state.error = { code: '42501' };
  expect(await readSecurityLog()).toEqual({ ok: false, error: 'unavailable' });
  expect(await securityEventCounts()).toEqual({ total: 0, recent: 0 });
});

test('the Security tab counts every alert and those of the last 24 hours', async () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  expect(await securityEventCounts(now)).toEqual({ total: 3, recent: 3 });
  expect(state.queries).toContainEqual(['security_events', 'select:id:head']);
  expect(state.queries).toContainEqual(['security_events', 'select:id:head', 'gte:at:2026-12-12T12:00:00.000Z']);
});

test('details become short plain text', () => {
  expect(describeDetails({ a: 1, b: '<script>', c: { d: true } })).toBe('a: 1 · b: <script> · c: {"d":true}');
  expect(describeDetails({ long: 'x'.repeat(500) })).toBe('long: ' + 'x'.repeat(120));
  expect(describeDetails(Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['k' + i, i]))).split(' · ')).toHaveLength(8);
});
