import { beforeEach, expect, test, vi } from 'vitest';

// The contact action against a simulated database and request: nothing here reaches Supabase.
const state = vi.hoisted(() => ({
  calls: [] as { name: string; args: Record<string, unknown> }[],
  answer: { error: null } as { error: { code?: string; message?: string } | null },
  headers: new Map<string, string>([['x-real-ip', '203.0.113.7']]),
  throws: false,
}));
vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => state.headers.get(name) ?? null }) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    if (state.throws) throw new Error('network down: private detail');
    return { rpc: async (name: string, args: Record<string, unknown>) => { state.calls.push({ name, args }); return state.answer; } };
  },
}));

import { sendContactMessage } from './actions';
import { contactSchema } from './schema';

const valid = { name: '  Tailine  ', email: 'Cliente@Example.com', phone: '+1 (604) 555-0101', message: 'Quero um porta-retrato.\nCom luz.', locale: 'pt', website: '' };

beforeEach(() => {
  Object.assign(state, { calls: [], answer: { error: null }, throws: false, headers: new Map([['x-real-ip', '203.0.113.7']]) });
});

test('a valid message is sent once, trimmed, with a hashed sender and never the raw address', async () => {
  expect(await sendContactMessage(valid)).toEqual({ ok: true });
  expect(state.calls).toHaveLength(1);
  const { name, args } = state.calls[0];
  expect(name).toBe('submit_contact_message');
  expect(args).toMatchObject({ p_name: 'Tailine', p_email: 'Cliente@Example.com', p_phone: '+1 (604) 555-0101', p_message: 'Quero um porta-retrato.\nCom luz.', p_locale: 'pt' });
  expect(args.p_sender_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(args)).not.toContain('203.0.113.7');
});

test('the same sender always gets the same hash and another sender a different one', async () => {
  await sendContactMessage(valid);
  await sendContactMessage(valid);
  state.headers = new Map([['x-forwarded-for', '198.51.100.9, 10.0.0.1']]);
  await sendContactMessage(valid);
  const [a, b, c] = state.calls.map((call) => call.args.p_sender_hash);
  expect(a).toBe(b);
  expect(c).not.toBe(a);
});

test('invalid input is refused before the database, naming only the fields at fault', async () => {
  const cases: [Record<string, unknown>, string[]][] = [
    [{ ...valid, name: '   ' }, ['name']],
    [{ ...valid, email: 'not-an-email' }, ['email']],
    [{ ...valid, phone: '555<script>' }, ['phone']],
    [{ ...valid, message: '' }, ['message']],
    [{ ...valid, message: 'x'.repeat(4001) }, ['message']],
    [{ ...valid, name: 'a\u0000b' }, ['name']],
    [{ ...valid, name: 'x'.repeat(121), email: 'x' }, ['name', 'email']],
  ];
  for (const [input, fields] of cases) expect(await sendContactMessage(input)).toEqual({ ok: false, error: 'invalid', fields });
  for (const input of [null, 'text', { ...valid, locale: 'es' }, { ...valid, extra: 1 }, { ...valid, website: 'x'.repeat(201) }]) {
    expect((await sendContactMessage(input)).ok).toBe(false);
  }
  expect(state.calls).toHaveLength(0);
});

test('a filled honeypot looks like success to the bot but writes nothing', async () => {
  expect(await sendContactMessage({ ...valid, website: 'http://spam.example' })).toEqual({ ok: true });
  expect(state.calls).toHaveLength(0);
});

test('database answers become short codes, never database messages', async () => {
  state.answer = { error: { code: '54000', message: 'Too many messages' } };
  expect(await sendContactMessage(valid)).toEqual({ ok: false, error: 'rateLimited' });
  state.answer = { error: { code: '23514', message: 'violates check constraint contact_messages_email_check' } };
  expect(await sendContactMessage(valid)).toEqual({ ok: false, error: 'invalid', fields: [] });
  state.answer = { error: { code: 'PGRST202', message: 'Could not find the function public.submit_contact_message' } };
  expect(await sendContactMessage(valid)).toEqual({ ok: false, error: 'unavailable' });
  state.throws = true;
  expect(await sendContactMessage(valid)).toEqual({ ok: false, error: 'unavailable' });
});

test('the browser and the server share one schema with the database limits', () => {
  expect(contactSchema.safeParse({ ...valid, phone: '' }).success).toBe(true);
  expect(contactSchema.safeParse({ name: 'A', email: 'a@b.co', message: 'Oi', locale: 'fr' }).success).toBe(true);
  expect(contactSchema.safeParse({ ...valid, email: 'a@b' }).success).toBe(false);
  expect(contactSchema.safeParse({ ...valid, phone: 'x'.repeat(41) }).success).toBe(false);
});

test('the server token reaches the database only when it is configured', async () => {
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', '');
  await sendContactMessage(valid);
  expect(state.calls[0].args).not.toHaveProperty('p_token');
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', 'server-only-token');
  await sendContactMessage(valid);
  expect(state.calls[1].args.p_token).toBe('server-only-token');
  vi.unstubAllEnvs();
});

test('a database refusal of a missing token is reported as unavailable, without details', async () => {
  state.answer = { error: { code: '42501', message: 'Contact form token required' } };
  expect(await sendContactMessage(valid)).toEqual({ ok: false, error: 'unavailable' });
});
