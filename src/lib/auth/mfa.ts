'use server';

import { z } from '@/lib/zod';
import { getPendingAdmin } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';
import { takeActionSlot } from '@/lib/rate-limit';
import { logAdminAction } from '@/lib/security/audit';
import { noteSecurityEvent } from '@/lib/security/events';

// The second factor of administrators (TOTP, audit 2026-12-12, SEC-008/SEC-134). Only an
// administrator account still at the first factor may call these: everyone else gets 'forbidden'.
export type MfaStart =
  | { ok: true; mode: 'verify'; factorId: string }
  | { ok: true; mode: 'enroll'; factorId: string; qr: string; secret: string }
  | { ok: false; error: 'forbidden' | 'unavailable' };
export type MfaResult = { ok: true } | { ok: false; error: 'forbidden' | 'invalid' | 'rate' | 'unavailable' };

const verifySchema = z.object({ factorId: z.uuid(), code: z.string().regex(/^[0-9]{6}$/) }).strict();
const qrSource = (qr: string) => (qr.startsWith('data:image/svg+xml') ? qr : 'data:image/svg+xml;utf-8,' + qr);

export async function startMfa(): Promise<MfaStart> {
  if (!(await getPendingAdmin())) return { ok: false, error: 'forbidden' };
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) return { ok: false, error: 'unavailable' };
    const verified = data.totp.find((factor) => factor.status === 'verified');
    if (verified) return { ok: true, mode: 'verify', factorId: verified.id };
    // Leftovers of an enrollment that was never finished are removed before a new one starts.
    for (const factor of data.all.filter((item) => item.factor_type === 'totp' && item.status === 'unverified')) {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
    const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Imaginne Lab ' + Date.now().toString(36), issuer: 'Imaginne Lab' });
    if (enrolled.error || !enrolled.data) return { ok: false, error: 'unavailable' };
    return { ok: true, mode: 'enroll', factorId: enrolled.data.id, qr: qrSource(enrolled.data.totp.qr_code), secret: enrolled.data.totp.secret };
  } catch { return { ok: false, error: 'unavailable' }; }
}

export async function verifyMfa(input: unknown): Promise<MfaResult> {
  const parsed = verifySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  if (!(await getPendingAdmin())) return { ok: false, error: 'forbidden' };
  // Counted per account by the database: the auth server sees only this site's address.
  if (!(await takeActionSlot('mfa_verify'))) return { ok: false, error: 'rate' };
  try {
    const supabase = await createClient();
    const factors = await supabase.auth.mfa.listFactors();
    const factor = factors.data?.all.find((item) => item.id === parsed.data.factorId && item.factor_type === 'totp');
    if (factors.error || !factor) return { ok: false, error: 'invalid' };
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data.code });
    if (error) return { ok: false, error: error.status === 429 ? 'rate' : 'invalid' };
    // The session is now at aal2. A first verification is a new authenticator: on the record.
    if (factor.status === 'unverified') {
      await logAdminAction('mfa_enrolled', factor.id, {}, supabase);
      await noteSecurityEvent('mfa_enrolled');
    }
    return { ok: true };
  } catch { return { ok: false, error: 'unavailable' }; }
}
