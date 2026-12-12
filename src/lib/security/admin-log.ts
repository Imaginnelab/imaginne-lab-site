import 'server-only';
import { getAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';

// Reads for the admin Security page (SEC-139/SEC-140). The caller is checked here and RLS
// checks again: only an administrator at the second factor reads either table.
export const SECURITY_LOG_LIMIT = 50;

type Details = Record<string, unknown>;
export type SecurityEvent = { id: number; at: string; kind: string; details: Details };
export type AuditEntry = { id: number; at: string; actor: string; action: string; target: string; details: Details };
export type SecurityLog =
  | { ok: true; events: SecurityEvent[]; audit: AuditEntry[]; recent: number }
  | { ok: false; error: 'signIn' | 'unavailable' };

const plain = (value: unknown): Details => (value && typeof value === 'object' && !Array.isArray(value) ? value as Details : {});

export async function readSecurityLog(now = Date.now()): Promise<SecurityLog> {
  if (!(await getAdmin())) return { ok: false, error: 'signIn' };
  try {
    const supabase = await createClient();
    const since = new Date(now - 24 * 60 * 60_000).toISOString();
    const [events, audit, recent] = await Promise.all([
      supabase.from('security_events').select('id,at,kind,details').order('id', { ascending: false }).limit(SECURITY_LOG_LIMIT),
      supabase.from('admin_audit').select('id,at,actor,action,target,details').order('id', { ascending: false }).limit(SECURITY_LOG_LIMIT),
      supabase.from('security_events').select('id', { count: 'exact', head: true }).gte('at', since),
    ]);
    if (events.error || audit.error || recent.error) return { ok: false, error: 'unavailable' };
    return {
      ok: true, recent: recent.count ?? 0,
      events: (events.data ?? []).map((row) => ({ id: row.id, at: row.at, kind: row.kind, details: plain(row.details) })),
      audit: (audit.data ?? []).map((row) => ({ id: row.id, at: row.at, actor: row.actor, action: row.action, target: row.target ?? '', details: plain(row.details) })),
    };
  } catch { return { ok: false, error: 'unavailable' }; }
}

// Only the 24-hour count, for the dashboard badge. Zero when it cannot be read.
export async function recentSecurityEvents(now = Date.now()): Promise<number> {
  if (!(await getAdmin())) return 0;
  try {
    const supabase = await createClient();
    const { count, error } = await supabase.from('security_events').select('id', { count: 'exact', head: true })
      .gte('at', new Date(now - 24 * 60 * 60_000).toISOString());
    return error ? 0 : count ?? 0;
  } catch { return 0; }
}

// Details as short "key: value" text. React escapes it; long values are cut.
export function describeDetails(details: Details): string {
  return Object.entries(details).slice(0, 8)
    .map(([key, value]) => key + ': ' + (typeof value === 'object' ? JSON.stringify(value) : String(value)).slice(0, 120)).join(' · ');
}
