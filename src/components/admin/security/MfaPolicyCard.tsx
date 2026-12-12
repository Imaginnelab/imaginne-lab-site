'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { NavigationLink } from '@/components/navigation/NavigationLink';
import { setAdminMfaRequired } from '@/lib/admin/mfa-policy-actions';

type Copy = AdminDictionary['security'];

// The switch that makes the authenticator mandatory for administrators. Off by default. It can
// only be turned on from a session that passed the second factor (checked again on the server
// and in the database), so whoever turns it on is never locked out.
export function MfaPolicyCard({ required, verified, setupHref, copy }: { required: boolean; verified: boolean; setupHref: string; copy: Copy }) {
  const [on, setOn] = useState(required);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const router = useRouter();
  const blocked = !on && !verified;
  return <section className="admin-card security-mfa" aria-labelledby="security-mfa-title" aria-busy={pending}>
    <h2 id="security-mfa-title">{copy.mfaTitle}</h2>
    <p id="security-mfa-help">{copy.mfaHelp}</p>
    <div className="maintenance-row">
      <button className="switch is-icon" id="security-mfa-switch" type="button" role="switch" aria-checked={on}
        aria-labelledby="security-mfa-title" aria-describedby="security-mfa-help" disabled={pending || blocked} aria-busy={pending ? 'true' : undefined}
        onClick={() => start(async () => {
          setError('');
          const result = await setAdminMfaRequired(!on).catch(() => ({ ok: false as const, code: 'failed' as const }));
          if (result.ok) { setOn(result.required); router.refresh(); return; }
          setError(result.code === 'needsFactor' ? copy.mfaNeedsFactor : copy.mfaError);
        })}><span className="switch-thumb" /></button>
      <span className="maintenance-state" id="security-mfa-state" aria-live="polite">{pending ? copy.mfaSaving : on ? copy.mfaOn : copy.mfaOff}</span>
    </div>
    {verified ? <p className="security-mfa-note">{copy.mfaVerified}</p>
      : <p className="security-mfa-note">{blocked ? copy.mfaNeedsFactor + ' ' : ''}<NavigationLink href={setupHref}>{copy.mfaSetup}</NavigationLink></p>}
    <p className="form-error" id="security-mfa-error" role="alert">{error}</p>
  </section>;
}
