import 'server-only';
import { createClient } from '@/lib/supabase/server';

export type LimitedAction = 'checkout' | 'shipping_quote' | 'mfa_verify';

// Asks the database whether the signed-in account may run one more provider call. The account
// and the limits are decided there (see take_action_slot); any failure counts as "no".
export async function takeActionSlot(action: LimitedAction): Promise<boolean> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('take_action_slot', { p_action: action }).abortSignal(AbortSignal.timeout(8_000));
    return !error && data === true;
  } catch { return false; }
}
