import 'server-only';
import { z } from '@/lib/zod';
import { getAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';

// Reads for the admin inbox. The caller is checked here, next to the data, and RLS checks
// again in the database (only administrators may read contact messages).

export const INBOX_PAGE = 20;
// Pages are counted from 1, as the page bar shows them.
export const inboxPageSchema = z.coerce.number().int().min(1).max(500).catch(1);

export type InboxMessage = { id: string; name: string; email: string; phone: string; message: string; locale: string; handled: boolean; createdAt: string };
export type InboxResult =
  | { ok: true; messages: InboxMessage[]; total: number; pages: number; pending: number }
  | { ok: false; error: 'signIn' | 'schema' | 'unavailable' | 'range' };

export async function listContactMessages(page: number): Promise<InboxResult> {
  if (!(await getAdmin())) return { ok: false, error: 'signIn' };
  try {
    const supabase = await createClient();
    const offset = (page - 1) * INBOX_PAGE;
    const [list, open] = await Promise.all([
      supabase.from('contact_messages').select('id,name,email,phone,message,locale,handled,created_at', { count: 'exact' })
        .order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + INBOX_PAGE - 1),
      supabase.from('contact_messages').select('id', { count: 'exact', head: true }).eq('handled', false),
    ]);
    // A page past the last one (its messages were deleted meanwhile): the page sends the reader back.
    if (list.error?.code === 'PGRST103') return { ok: false, error: 'range' };
    if (list.error) return { ok: false, error: ['42P01', 'PGRST205'].includes(list.error.code ?? '') ? 'schema' : 'unavailable' };
    const rows = list.data ?? [];
    return {
      ok: true, total: list.count ?? rows.length, pages: Math.max(1, Math.ceil((list.count ?? rows.length) / INBOX_PAGE)), pending: open.count ?? 0,
      messages: rows.map((row) => ({
        id: row.id, name: row.name, email: row.email, phone: row.phone, message: row.message,
        locale: row.locale, handled: row.handled, createdAt: row.created_at,
      })),
    };
  } catch { return { ok: false, error: 'unavailable' }; }
}

// Only the number of messages not yet handled, for the badge on the Messages tab. Zero when it cannot be read.
export async function pendingContactMessages(): Promise<number> {
  if (!(await getAdmin())) return 0;
  try {
    const supabase = await createClient();
    const { count, error } = await supabase.from('contact_messages').select('id', { count: 'exact', head: true }).eq('handled', false);
    return error ? 0 : count ?? 0;
  } catch { return 0; }
}
