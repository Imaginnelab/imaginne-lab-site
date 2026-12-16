import { beforeEach, expect, test, vi } from 'vitest';

// The contact action against a simulated database and request: nothing here reaches Supabase.
const state = vi.hoisted(() => ({ closed: false,
  calls: [] as { name: string; args: Record<string, unknown> }[],
  answer: { error: null } as { error: { code?: string; message?: string } | null },
  headers: new Map<string, string>([['x-real-ip', '203.0.113.7']]),
  throws: false,
  ticket: { data: '50000000-0000-4000-8000-000000000001', error: null } as { data: unknown; error: { code?: string } | null },
  uploads: [] as { path: string; size: number; contentType?: string; upsert?: boolean }[],
  uploadError: null as { message: string } | null,
}));
vi.mock('@/lib/dal', () => ({ siteOpen: async () => !state.closed }));
vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => state.headers.get(name) ?? null }) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    if (state.throws) throw new Error('network down: private detail');
    return {
      rpc: async (name: string, args: Record<string, unknown>) => {
        state.calls.push({ name, args });
        return name === 'create_contact_upload_ticket' ? state.ticket : state.answer;
      },
      storage: { from: (bucket: string) => ({ upload: async (path: string, bytes: Uint8Array, options: { contentType?: string; upsert?: boolean }) => {
        state.uploads.push({ path: bucket + ':' + path, size: bytes.length, contentType: options.contentType, upsert: options.upsert });
        return { error: state.uploadError };
      } }) },
    };
  },
}));

import { sendContactMessage } from './actions';
import { contactSchema } from './schema';

const valid = { name: '  Tailine  ', email: 'Cliente@Example.com', phone: '+1 (604) 555-0101', message: 'Quero um porta-retrato.\nCom luz.', locale: 'pt', website: '' };

beforeEach(() => {
  Object.assign(state, { closed: false, calls: [], answer: { error: null }, throws: false, headers: new Map([['x-real-ip', '203.0.113.7']]),
    ticket: { data: '50000000-0000-4000-8000-000000000001', error: null }, uploads: [], uploadError: null });
});

test('a valid message is sent once, trimmed, with a hashed sender and never the raw address', async () => {
  expect(await sendContactMessage(valid, undefined)).toEqual({ ok: true });
  expect(state.calls).toHaveLength(1);
  const { name, args } = state.calls[0];
  expect(name).toBe('submit_contact_message');
  expect(args).toMatchObject({ p_name: 'Tailine', p_email: 'Cliente@Example.com', p_phone: '+1 (604) 555-0101', p_message: 'Quero um porta-retrato.\nCom luz.', p_locale: 'pt' });
  expect(args.p_sender_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(args)).not.toContain('203.0.113.7');
});

test('the same sender always gets the same hash and another sender a different one', async () => {
  await sendContactMessage(valid, undefined);
  await sendContactMessage(valid, undefined);
  state.headers = new Map([['x-forwarded-for', '198.51.100.9, 10.0.0.1']]);
  await sendContactMessage(valid, undefined);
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
  for (const [input, fields] of cases) expect(await sendContactMessage(input, undefined)).toEqual({ ok: false, error: 'invalid', fields });
  for (const input of [null, 'text', { ...valid, locale: 'es' }, { ...valid, extra: 1 }, { ...valid, website: 'x'.repeat(201) }]) {
    expect((await sendContactMessage(input, undefined)).ok).toBe(false);
  }
  expect(state.calls).toHaveLength(0);
});

test('a filled honeypot looks like success to the bot but writes nothing', async () => {
  expect(await sendContactMessage({ ...valid, website: 'http://spam.example' }, undefined)).toEqual({ ok: true });
  expect(state.calls).toHaveLength(0);
});

test('database answers become short codes, never database messages', async () => {
  state.answer = { error: { code: '54000', message: 'Too many messages' } };
  expect(await sendContactMessage(valid, undefined)).toEqual({ ok: false, error: 'rateLimited' });
  state.answer = { error: { code: '23514', message: 'violates check constraint contact_messages_email_check' } };
  expect(await sendContactMessage(valid, undefined)).toEqual({ ok: false, error: 'invalid', fields: [] });
  state.answer = { error: { code: 'PGRST202', message: 'Could not find the function public.submit_contact_message' } };
  expect(await sendContactMessage(valid, undefined)).toEqual({ ok: false, error: 'unavailable' });
  state.throws = true;
  expect(await sendContactMessage(valid, undefined)).toEqual({ ok: false, error: 'unavailable' });
});

test('the browser and the server share one schema with the database limits', () => {
  expect(contactSchema.safeParse({ ...valid, phone: '' }).success).toBe(true);
  expect(contactSchema.safeParse({ name: 'A', email: 'a@b.co', message: 'Oi', locale: 'fr' }).success).toBe(true);
  expect(contactSchema.safeParse({ ...valid, email: 'a@b' }).success).toBe(false);
  expect(contactSchema.safeParse({ ...valid, phone: 'x'.repeat(41) }).success).toBe(false);
});

test('the server token reaches the database only when it is configured', async () => {
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', '');
  await sendContactMessage(valid, undefined);
  expect(state.calls[0].args).not.toHaveProperty('p_token');
  vi.stubEnv('CONTACT_SUBMIT_TOKEN', 'server-only-token');
  await sendContactMessage(valid, undefined);
  expect(state.calls[1].args.p_token).toBe('server-only-token');
  vi.unstubAllEnvs();
});

test('a database refusal of a missing token is reported as unavailable, without details', async () => {
  state.answer = { error: { code: '42501', message: 'Contact form token required' } };
  expect(await sendContactMessage(valid, undefined)).toEqual({ ok: false, error: 'unavailable' });
});

// Real image headers padded to a plausible size; the declared type is deliberately wrong.
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(1)])], { type: 'image/png' });
const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(60).fill(2)])], { type: 'image/png' });
const webp = () => new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...new Array(60).fill(3)])]);
const form = (...files: Blob[]) => { const data = new FormData(); for (const file of files) data.append('files', file, 'photo.jpg'); return data; };

test('photos are checked by their bytes, stored under a one-time ticket and tied to the message', async () => {
  expect(await sendContactMessage(valid, form(jpeg(), png(), webp()))).toEqual({ ok: true });
  expect(state.calls.map((call) => call.name)).toEqual(['create_contact_upload_ticket', 'submit_contact_message']);
  expect(state.calls[0].args.p_sender_hash).toBe(state.calls[1].args.p_sender_hash);
  const ticket = '50000000-0000-4000-8000-000000000001';
  expect(state.uploads).toEqual([
    { path: 'contact-attachments:' + ticket + '/0.jpg', size: 64, contentType: 'image/jpeg', upsert: false },
    { path: 'contact-attachments:' + ticket + '/1.png', size: 68, contentType: 'image/png', upsert: false },
    { path: 'contact-attachments:' + ticket + '/2.webp', size: 72, contentType: 'image/webp', upsert: false },
  ]);
  expect(state.calls[1].args).toMatchObject({ p_ticket: ticket, p_attachments: [ticket + '/0.jpg', ticket + '/1.png', ticket + '/2.webp'] });
});

test('anything that is not a real photo within the limits is refused before the database', async () => {
  const page = new Blob(['<html><script>alert(1)</script></html>'.padEnd(80, ' ')], { type: 'image/jpeg' });
  const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'.padEnd(80, ' ')], { type: 'image/svg+xml' });
  const big = new Blob([new Uint8Array([0xff, 0xd8, 0xff]), new Uint8Array(1_000_001)]);
  const other = new FormData(); other.append('payload', jpeg());
  const text = new FormData(); text.append('files', 'not a file');
  for (const attachments of [form(page), form(svg), form(big), form(jpeg(), jpeg(), jpeg(), jpeg(), jpeg()), form(new Blob([])), other, text, { files: [] }, 'x']) {
    expect(await sendContactMessage(valid, attachments)).toEqual({ ok: false, error: 'attachments' });
  }
  expect(state.calls).toHaveLength(0);
  expect(state.uploads).toHaveLength(0);
});

test('a ticket refusal or a failed upload never sends the message half-way', async () => {
  state.ticket = { data: null, error: { code: '54000' } };
  expect(await sendContactMessage(valid, form(jpeg()))).toEqual({ ok: false, error: 'rateLimited' });
  expect(state.uploads).toHaveLength(0);
  state.ticket = { data: '50000000-0000-4000-8000-000000000001', error: null };
  state.uploadError = { message: 'new row violates row-level security policy' };
  state.calls = [];
  expect(await sendContactMessage(valid, form(jpeg()))).toEqual({ ok: false, error: 'unavailable' });
  expect(state.calls.map((call) => call.name)).toEqual(['create_contact_upload_ticket']);
  // A malformed ticket is never used as a storage path.
  state.ticket = { data: '../other', error: null }; state.uploadError = null; state.uploads = [];
  expect(await sendContactMessage(valid, form(jpeg()))).toEqual({ ok: false, error: 'unavailable' });
  expect(state.uploads).toHaveLength(0);
});

test('under maintenance nothing is received, not even from a page opened before it', async () => {
  state.closed = true;
  expect(await sendContactMessage(valid, undefined)).toEqual({ ok: false, error: 'unavailable' });
  expect(state.calls).toHaveLength(0);
});
