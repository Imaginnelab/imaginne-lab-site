import 'server-only';
import { z } from '@/lib/zod';
import { getAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';

// Reads for the admin inbox. The caller is checked here, next to the data, and RLS checks
// again in the database (only administrators may read contact messages).

export const INBOX_PAGE = 20;
// Pages are counted from 1, as the page bar shows them.
export const inboxPageSchema = z.coerce.number().int().min(1).max(500).catch(1);

export type InboxAttachment = { url: string; name: string };
export type InboxMessage = {
  id: string; name: string; email: string; phone: string; message: string; locale: string; handled: boolean; createdAt: string;
  attachments: InboxAttachment[];
};
// Photos stay private: the page gets short-lived signed links (an hour), made for the admin.
export const ATTACHMENT_BUCKET = 'contact-attachments';
const LINK_SECONDS = 3600;
const PATH = /^[0-9a-f-]{36}\/[0-3]\.(jpg|png|webp)$/;
export type InboxResult =
  | { ok: true; messages: InboxMessage[]; total: number; pages: number; pending: number }
  | { ok: false; error: 'signIn' | 'schema' | 'unavailable' | 'range' };

export async function listContactMessages(page: number): Promise<InboxResult> {
  if (!(await getAdmin())) return { ok: false, error: 'signIn' };
  try {
    const supabase = await createClient();
    const offset = (page - 1) * INBOX_PAGE;
    const [list, open] = await Promise.all([
      supabase.from('contact_messages').select('id,name,email,phone,message,locale,handled,created_at,attachment_paths', { count: 'exact' })
        .order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + INBOX_PAGE - 1),
      supabase.from('contact_messages').select('id', { count: 'exact', head: true }).eq('handled', false),
    ]);
    // A page past the last one (its messages were deleted meanwhile): the page sends the reader back.
    if (list.error?.code === 'PGRST103') return { ok: false, error: 'range' };
    if (list.error) return { ok: false, error: ['42P01', 'PGRST205'].includes(list.error.code ?? '') ? 'schema' : 'unavailable' };
    const rows = list.data ?? [];
    const paths = rows.flatMap((row) => (row.attachment_paths ?? []).filter((path) => PATH.test(path)));
    const links = new Map<string, string>();
    if (paths.length) {
      const signed = await supabase.storage.from(ATTACHMENT_BUCKET).createSignedUrls(paths, LINK_SECONDS);
      for (const item of signed.data ?? []) if (item.path && item.signedUrl && !item.error) links.set(item.path, item.signedUrl);
    }
    return {
      ok: true, total: list.count ?? rows.length, pages: Math.max(1, Math.ceil((list.count ?? rows.length) / INBOX_PAGE)), pending: open.count ?? 0,
      messages: rows.map((row) => ({
        id: row.id, name: row.name, email: row.email, phone: row.phone, message: row.message,
        locale: row.locale, handled: row.handled, createdAt: row.created_at,
        attachments: (row.attachment_paths ?? []).flatMap((path, index) => {
          const url = links.get(path);
          return url && url.startsWith('https://') ? [{ url, name: String(index + 1) }] : [];
        }),
      })),
    };
  } catch { return { ok: false, error: 'unavailable' }; }
}

// How many messages there are and how many are not handled yet, for the Messages tab. Zero when they cannot be read.
export async function contactMessageCounts(): Promise<{ total: number; pending: number }> {
  if (!(await getAdmin())) return { total: 0, pending: 0 };
  try {
    const supabase = await createClient();
    const [all, open] = await Promise.all([
      supabase.from('contact_messages').select('id', { count: 'exact', head: true }),
      supabase.from('contact_messages').select('id', { count: 'exact', head: true }).eq('handled', false),
    ]);
    return { total: all.error ? 0 : all.count ?? 0, pending: open.error ? 0 : open.count ?? 0 };
  } catch { return { total: 0, pending: 0 }; }
}
