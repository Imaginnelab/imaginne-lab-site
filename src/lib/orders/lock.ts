import 'server-only';
import { createClient } from '@/lib/supabase/server';

// One editor per order across every server instance: a 30-second lease kept by the database
// (take_order_lock, administrators with MFA only). While another lease is live the edit is
// refused as a conflict; the revision check still catches edits made from a stale page.
export async function withOrderLock<T>(id: string, action: () => Promise<T>, busy: () => T): Promise<T> {
  const supabase = await createClient();
  const { data: holder, error } = await supabase.rpc('take_order_lock', { p_order: id }).abortSignal(AbortSignal.timeout(8_000));
  if (error) throw new Error('lock unavailable');
  if (!holder) return busy();
  try { return await action(); }
  finally { await supabase.rpc('release_order_lock', { p_order: id, p_holder: holder }).then(() => undefined, () => undefined); }
}
