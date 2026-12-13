import 'server-only';
import { getAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';

// Reads for the admin Security page (SEC-139/SEC-140). The caller is checked here and RLS
// checks again: only an administrator at the second factor reads either table.
// Twenty rows a page in each table, like every list of the site.
export const SECURITY_LOG_PAGE = 20;

type Details = Record<string, unknown>;
export type SecurityEvent = { id: number; at: string; kind: string; details: Details };
export type AuditEntry = { id: number; at: string; actor: string; action: string; target: string; details: Details };
export type SecurityLog =
  | { ok: true; events: SecurityEvent[]; audit: AuditEntry[]; recent: number; eventTotal: number; auditTotal: number }
  | { ok: false; error: 'signIn' | 'unavailable' | 'range' };

const range = (page: number): [number, number] => [(page - 1) * SECURITY_LOG_PAGE, page * SECURITY_LOG_PAGE - 1];
const plain = (value: unknown): Details => (value && typeof value === 'object' && !Array.isArray(value) ? value as Details : {});

export async function readSecurityLog(pages: { alerts: number; activity: number } = { alerts: 1, activity: 1 }, now = Date.now()): Promise<SecurityLog> {
  if (!(await getAdmin())) return { ok: false, error: 'signIn' };
  try {
    const supabase = await createClient();
    const since = new Date(now - 24 * 60 * 60_000).toISOString();
    const [events, audit, recent] = await Promise.all([
      supabase.from('security_events').select('id,at,kind,details', { count: 'exact' }).order('id', { ascending: false }).range(...range(pages.alerts)),
      supabase.from('admin_audit').select('id,at,actor,action,target,details', { count: 'exact' }).order('id', { ascending: false }).range(...range(pages.activity)),
      supabase.from('security_events').select('id', { count: 'exact', head: true }).gte('at', since),
    ]);
    // A page past the last one: the page sends the reader back to the first.
    if (events.error?.code === 'PGRST103' || audit.error?.code === 'PGRST103') return { ok: false, error: 'range' };
    if (events.error || audit.error || recent.error) return { ok: false, error: 'unavailable' };
    return {
      ok: true, recent: recent.count ?? 0, eventTotal: events.count ?? 0, auditTotal: audit.count ?? 0,
      events: (events.data ?? []).map((row) => ({ id: row.id, at: row.at, kind: row.kind, details: plain(row.details) })),
      audit: (audit.data ?? []).map((row) => ({ id: row.id, at: row.at, actor: row.actor, action: row.action, target: row.target ?? '', details: plain(row.details) })),
    };
  } catch { return { ok: false, error: 'unavailable' }; }
}

// How many alerts there are in all and in the last 24 hours, for the Security tab. Zero when they cannot be read.
export async function securityEventCounts(now = Date.now()): Promise<{ total: number; recent: number }> {
  if (!(await getAdmin())) return { total: 0, recent: 0 };
  try {
    const supabase = await createClient();
    const [all, recent] = await Promise.all([
      supabase.from('security_events').select('id', { count: 'exact', head: true }),
      supabase.from('security_events').select('id', { count: 'exact', head: true }).gte('at', new Date(now - 24 * 60 * 60_000).toISOString()),
    ]);
    return { total: all.error ? 0 : all.count ?? 0, recent: recent.error ? 0 : recent.count ?? 0 };
  } catch { return { total: 0, recent: 0 }; }
}

// E-mails that should have gone out and did not, in the last seven days (admin dashboard warning).
export async function unsentEmailCount(now = Date.now()): Promise<number> {
  if (!(await getAdmin())) return 0;
  try {
    const supabase = await createClient();
    const { count, error } = await supabase.from('security_events').select('id', { count: 'exact', head: true })
      .eq('kind', 'email_unsent').gte('at', new Date(now - 7 * 24 * 60 * 60_000).toISOString());
    return error ? 0 : count ?? 0;
  } catch { return 0; }
}

// Details as short "key: value" text. React escapes it; long values are cut.
export function describeDetails(details: Details): string {
  return Object.entries(details).slice(0, 8)
    .map(([key, value]) => key + ': ' + (typeof value === 'object' ? JSON.stringify(value) : String(value)).slice(0, 120)).join(' · ');
}
