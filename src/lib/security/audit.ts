import 'server-only';
import { createClient } from '@/lib/supabase/server';

export type AdminAction = 'product_create' | 'product_update' | 'product_active' | 'product_delete' | 'coupon_create' | 'coupon_update'
  | 'coupon_active' | 'coupon_delete' | 'filament_create' | 'filament_update' | 'filament_active' | 'filament_delete' | 'maintenance' | 'order_status' | 'message_handled' | 'message_delete' | 'mfa_enrolled' | 'mfa_policy';

// Append-only trail of what an administrator changed. The database writes the acting account
// from the session itself (log_admin_action), so it cannot be written in someone else's name,
// and nobody can edit or delete an entry. Called after the change succeeded.
export async function logAdminAction(action: AdminAction, target = '', details: Record<string, string | number | boolean | null> = {},
  client?: Awaited<ReturnType<typeof createClient>>): Promise<boolean> {
  try {
    // A caller that just changed the session (the second factor) passes its own client.
    const supabase = client ?? await createClient();
    const { error } = await supabase.rpc('log_admin_action', { p_action: action, p_target: target.slice(0, 200), p_details: details })
      .abortSignal(AbortSignal.timeout(5_000));
    return !error;
  } catch { return false; }
}
