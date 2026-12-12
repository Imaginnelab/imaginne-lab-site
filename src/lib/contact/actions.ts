'use server';

import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { contactSchema, type ContactField, type ContactResult } from './schema';

// The sender's network address, never stored: only a salted hash, used to limit how many
// messages one sender can send per hour (the database also caps the daily total).
async function senderHash(): Promise<string> {
  const list = await headers();
  const address = list.get('x-real-ip') ?? list.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const salt = process.env.CONTACT_HASH_SALT || 'imaginne-lab-contact';
  return createHash('sha256').update(salt + '\n' + address).digest('hex');
}

// Public action: anyone may call it directly, so everything is checked here and again by the
// database function. The answer is a short code, never a database message.
export async function sendContactMessage(input: unknown): Promise<ContactResult> {
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
      .filter((field): field is ContactField => ['name', 'email', 'phone', 'message'].includes(field));
    return { ok: false, error: 'invalid', fields };
  }
  const { website, ...message } = parsed.data;
  // A filled honeypot gets the same answer as a real message, so bots learn nothing.
  if (website) return { ok: true };
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc('submit_contact_message', {
      p_name: message.name, p_email: message.email, p_phone: message.phone,
      p_message: message.message, p_locale: message.locale, p_sender_hash: await senderHash(),
      // Proves to the database that the call comes from this server (see contact_gate).
      ...(process.env.CONTACT_SUBMIT_TOKEN ? { p_token: process.env.CONTACT_SUBMIT_TOKEN } : {}),
    });
    if (!error) return { ok: true };
    if (error.code === '54000') return { ok: false, error: 'rateLimited' };
    if (error.code === '23514' || error.code === '22001') return { ok: false, error: 'invalid', fields: [] };
    return { ok: false, error: 'unavailable' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
