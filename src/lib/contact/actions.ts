'use server';

import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { z } from '@/lib/zod';
import { createClient } from '@/lib/supabase/server';
import { siteOpen } from '@/lib/dal';
import { serverToken } from '@/lib/security/server-token';
import { contactSchema, type ContactField, type ContactResult } from './schema';
import { checkAttachments } from './attachments';

const BUCKET = 'contact-attachments';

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
// Photos come as a FormData with up to four "files" entries; each is checked by its bytes here
// and stored under a one-time upload ticket the browser never sees (see the migration
// 20261219_contact_attachments.sql).
export async function sendContactMessage(input: unknown, attachments: unknown): Promise<ContactResult> {
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
      .filter((field): field is ContactField => ['name', 'email', 'phone', 'message'].includes(field));
    return { ok: false, error: 'invalid', fields };
  }
  const { website, ...message } = parsed.data;
  // A filled honeypot gets the same answer as a real message, so bots learn nothing.
  if (attachments !== undefined && !(attachments instanceof FormData)) return { ok: false, error: 'attachments' };
  const entries = attachments ? [...attachments.keys()].every((key) => key === 'files') ? attachments.getAll('files') : null : [];
  const files = entries ? await checkAttachments(entries) : null;
  if (!files) return { ok: false, error: 'attachments' };
  if (website) return { ok: true };
  try {
    // Under maintenance nothing is received, not even from a page opened before it.
    if (!(await siteOpen())) return { ok: false, error: 'unavailable' };
    const supabase = await createClient();
    const sender = await senderHash();
    let ticket: string | null = null;
    const paths: string[] = [];
    if (files.length) {
      const created = await supabase.rpc('create_contact_upload_ticket', { p_sender_hash: sender, ...serverToken() });
      if (created.error) return { ok: false, error: created.error.code === '54000' ? 'rateLimited' : 'unavailable' };
      ticket = z.uuid().parse(created.data);
      const uploads = await Promise.all(files.map((file, index) => {
        const path = ticket + '/' + index + '.' + file.extension;
        paths.push(path);
        return supabase.storage.from(BUCKET).upload(path, file.bytes, { contentType: file.type, upsert: false, cacheControl: '3600' });
      }));
      if (uploads.some((upload) => upload.error)) return { ok: false, error: 'unavailable' };
    }
    const { error } = await supabase.rpc('submit_contact_message', {
      p_name: message.name, p_email: message.email, p_phone: message.phone,
      p_message: message.message, p_locale: message.locale, p_sender_hash: sender,
      ...(ticket ? { p_ticket: ticket, p_attachments: paths } : {}),
      // Proves to the database that the call comes from this server (see contact_gate).
      ...serverToken(),
    });
    if (!error) return { ok: true };
    if (error.code === '54000') return { ok: false, error: 'rateLimited' };
    if (error.code === '23514' || error.code === '22001') return { ok: false, error: 'invalid', fields: [] };
    return { ok: false, error: 'unavailable' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
