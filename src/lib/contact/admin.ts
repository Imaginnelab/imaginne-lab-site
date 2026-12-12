import 'server-only';
import { z } from '@/lib/zod';
import { getAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';

// Reads for the admin inbox. The caller is checked here, next to the data, and RLS checks
// again in the database (only administrators may read contact messages).

export const INBOX_PAGE = 20;
export const inboxPageSchema = z.coerce.number().int().min(0).max(500).catch(0);

export type InboxMessage = { id: string; name: string; email: string; phone: string; message: string; locale: string; handled: boolean; createdAt: string };
export type InboxResult =
  | { ok: true; messages: InboxMessage[]; hasMore: boolean; pending: number }
  | { ok: false; error: 'signIn' | 'schema' | 'unavailable' };

export async function listContactMessages(page: number): Promise<InboxResult> {
  if (!(await getAdmin())) return { ok: false, error: 'signIn' };
  try {
    const supabase = await createClient();
    const offset = page * INBOX_PAGE;
    const [list, open] = await Promise.all([
      supabase.from('contact_messages').select('id,name,email,phone,message,locale,handled,created_at')
        .order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + INBOX_PAGE),
      supabase.from('contact_messages').select('id', { count: 'exact', head: true }).eq('handled', false),
    ]);
    if (list.error) return { ok: false, error: ['42P01', 'PGRST205'].includes(list.error.code ?? '') ? 'schema' : 'unavailable' };
    const rows = list.data ?? [];
    return {
      ok: true, hasMore: rows.length > INBOX_PAGE, pending: open.count ?? 0,
      messages: rows.slice(0, INBOX_PAGE).map((row) => ({
        id: row.id, name: row.name, email: row.email, phone: row.phone, message: row.message,
        locale: row.locale, handled: row.handled, createdAt: row.created_at,
      })),
    };
  } catch { return { ok: false, error: 'unavailable' }; }
}
