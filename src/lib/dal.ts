import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

// isAdmin is the profile flag; mfa says whether this session passed the second factor (aal2);
// mfaRequired is the site setting that makes the second factor mandatory for administrators
// (off by default, switched on in admin → Security). admin is the decision: the profile flag,
// plus the second factor when it is required. The database applies the same rule (is_admin()).
export type CurrentUser = { id: string; email: string | null; fullName: string | null; isAdmin: boolean; mfa: boolean;
  mfaRequired: boolean; admin: boolean };

// The signed-in user, verified with the auth server (never trusted from the cookie alone),
// with the profile row that says whether they are an administrator. One lookup per request.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  // The assurance level comes from the verified token, never from anything the browser says.
  const { data: claims } = await supabase.auth.getClaims();
  const mfa = claims?.claims?.sub === data.user.id && claims.claims.aal === 'aal2';
  const { data: profile } = await supabase
    .from('users')
    .select('full_name, is_admin')
    .eq('id', data.user.id)
    .maybeSingle();
  const isAdmin = profile?.is_admin === true;
  const mfaRequired = isAdmin ? await adminMfaRequired(supabase) : false;
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    // Display only: the name typed at sign-up is the fallback. It is editable by the user, so
    // it never takes part in any permission decision.
    fullName: profile?.full_name ?? metadataName(data.user.user_metadata) ?? null,
    isAdmin,
    mfa,
    mfaRequired,
    admin: isAdmin && (mfa || !mfaRequired),
  };
});

function metadataName(metadata: unknown): string | null {
  if (typeof metadata !== 'object' || metadata === null) return null;
  const { full_name: fullName, name } = metadata as Record<string, unknown>;
  const value = typeof fullName === 'string' && fullName.trim() ? fullName : name;
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 100) : null;
}

// Whether administrators must pass the second factor. A failed read counts as "required": the
// administrator is then sent to the authenticator step instead of being let in on a guess.
async function adminMfaRequired(supabase: Awaited<ReturnType<typeof createClient>>): Promise<boolean> {
  try {
    const { data, error } = await supabase.from('site_settings').select('admin_mfa_required').eq('id', true).maybeSingle();
    return error || !data ? true : data.admin_mfa_required === true;
  } catch { return true; }
}

// Whether the store is open to whoever makes this request: always, except under maintenance,
// when only administrators (with the second factor when it is required) get in. Every public
// Server Action and route checks it first, so a tab left open before maintenance can do nothing
// either: the pages are only the first gate (MaintenanceGate). Sign-in and the account e-mail
// links stay open; the Stripe webhook too (payments already made must still be recorded).
export async function siteOpen(): Promise<boolean> {
  return !(await isUnderMaintenance()) || (await getAdmin()) !== null;
}

// For Server Actions and admin pages: the administrator, with the second factor when the site
// requires it, or null. Callers must stop on null (audit 2026-12-12, SEC-008).
export async function getAdmin(): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  return user?.admin ? user : null;
}

// An administrator account whose session has not passed the second factor: may open the
// authenticator step (to set it up, or because the site requires it).
export async function getPendingAdmin(): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  return user?.isAdmin && !user.mfa ? user : null;
}

// Whether the site is under maintenance. Unknown counts as "off": a failed read must not be
// what takes the site down (the database itself hides products while it is on).
export const isUnderMaintenance = cache(async (): Promise<boolean> => {
  // Local visual checks only: lets the pages render for a visitor on a developer machine. It is
  // ignored on Vercel, and the database keeps hiding products from non-administrators anyway.
  if (process.env.E2E_SKIP_MAINTENANCE === '1' && process.env.VERCEL !== '1') return false;
  const supabase = await createClient();
  const { data } = await supabase.from('site_settings').select('maintenance_mode').eq('id', true).maybeSingle();
  return data?.maintenance_mode === true;
});