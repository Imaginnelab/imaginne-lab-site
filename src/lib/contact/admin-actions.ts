'use server';

import { revalidatePath } from 'next/cache';
import { z } from '@/lib/zod';
import { getAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';
import type { AdminResult } from '@/lib/admin/schemas';
import { logAdminAction } from '@/lib/security/audit';
import { ATTACHMENT_BUCKET } from './admin';

// Changes to the admin inbox. Anyone can call a Server Action, so each one checks the caller
// and the input; RLS remains the real authorization.
const idSchema = z.uuid();
const refresh = () => revalidatePath('/[locale]/admin', 'page');

export async function setContactMessageHandled(id: unknown, handled: unknown): Promise<AdminResult> {
  if (!(await getAdmin())) return { ok: false, code: 'unauthorized' };
  const parsedId = idSchema.safeParse(id), parsedHandled = z.boolean().safeParse(handled);
  if (!parsedId.success || !parsedHandled.success) return { ok: false, code: 'invalid' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('contact_messages').update({ handled: parsedHandled.data }).eq('id', parsedId.data).select('id');
  if (error) return { ok: false, code: error.code === '42501' ? 'unauthorized' : 'failed' };
  if (!data?.length) return { ok: false, code: 'not_found' };
  await logAdminAction('message_handled', parsedId.data, { handled: parsedHandled.data });
  refresh();
  return { ok: true };
}

export async function deleteContactMessage(id: unknown): Promise<AdminResult> {
  if (!(await getAdmin())) return { ok: false, code: 'unauthorized' };
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, code: 'invalid' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('contact_messages').delete().eq('id', parsedId.data).select('id,attachment_paths');
  if (error) return { ok: false, code: error.code === '42501' ? 'unauthorized' : 'failed' };
  if (!data?.length) return { ok: false, code: 'not_found' };
  // The message's photos go with it (best effort: the message itself is already gone).
  const paths = (data[0].attachment_paths ?? []).filter((path) => /^[0-9a-f-]{36}\/[0-3]\.(jpg|png|webp)$/.test(path));
  if (paths.length) await supabase.storage.from(ATTACHMENT_BUCKET).remove(paths).catch(() => undefined);
  await logAdminAction('message_delete', parsedId.data, { photos: paths.length });
  refresh();
  return { ok: true };
}
