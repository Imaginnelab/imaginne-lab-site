import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { serverToken } from './server-token';

export type SecurityEventKind = 'login_throttled' | 'webhook_rejected' | 'payment_mismatch' | 'oversold' | 'refund' | 'reservation_failed' | 'mfa_enrolled' | 'email_unsent';

// Records something administrators must see (admin → Security). Details never carry
// passwords, card data, e-mails or network addresses. Best effort: a failed record never
// blocks the request that raised it.
export async function noteSecurityEvent(kind: SecurityEventKind, details: Record<string, string | number | boolean | null> = {}): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.rpc('note_security_event', { p_kind: kind, p_details: details, ...serverToken() }).abortSignal(AbortSignal.timeout(5_000));
  } catch { /* best effort */ }
}
