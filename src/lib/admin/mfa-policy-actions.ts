'use server';

import { revalidatePath } from 'next/cache';
import { z } from '@/lib/zod';
import { getAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';

// Whether administrators must pass the second factor (TOTP). Off by default; an administrator
// switches it on in admin → Security. Turning it on needs a session that already passed the
// second factor, so whoever turns it on has a working authenticator and cannot lock themselves
// out. The database checks the same and records the change in the admin audit trail.
export type MfaPolicyResult = { ok: true; required: boolean } | { ok: false; code: 'unauthorized' | 'invalid' | 'needsFactor' | 'failed' };

const policySchema = z.boolean();

export async function setAdminMfaRequired(input: unknown): Promise<MfaPolicyResult> {
  const parsed = policySchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' };
  const admin = await getAdmin();
  if (!admin) return { ok: false, code: 'unauthorized' };
  if (parsed.data && !admin.mfa) return { ok: false, code: 'needsFactor' };
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('set_admin_mfa_required', { p_on: parsed.data }).abortSignal(AbortSignal.timeout(8_000));
    if (error) return { ok: false, code: error.code === '42501' ? 'unauthorized' : 'failed' };
    revalidatePath('/', 'layout');
    return { ok: true, required: data === true };
  } catch { return { ok: false, code: 'failed' }; }
}
