'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { MfaStep } from '@/components/admin/mfa/MfaStep';
import { setAdminMfaRequired } from '@/lib/admin/mfa-policy-actions';

type Copy = AdminDictionary['security'];

// The switch that makes the authenticator mandatory for administrators. Off by default. Turning
// it on needs a session that passed the second factor (checked again on the server and in the
// database), so whoever turns it on is never locked out: without one, the switch opens the
// authenticator setup right here, and the requirement goes on as soon as the code is accepted.
export function MfaPolicyCard({ required, verified, copy, mfaCopy }: { required: boolean; verified: boolean; copy: Copy; mfaCopy: AdminDictionary['mfa'] }) {
  const [on, setOn] = useState(required);
  const [setup, setSetup] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const router = useRouter();

  async function save(next: boolean) {
    setError('');
    const result = await setAdminMfaRequired(next).catch(() => ({ ok: false as const, code: 'failed' as const }));
    if (result.ok) { setOn(result.required); setSetup(false); router.refresh(); return; }
    setError(result.code === 'needsFactor' ? copy.mfaNeedsFactor : copy.mfaError);
  }
  function toggle() {
    if (pending) return;
    if (!on && !verified) { setError(''); setSetup((open) => !open); return; }
    start(() => save(!on));
  }

  // While the setup is open the switch already shows "on", waiting for the code; "Not now"
  // puts it back. The requirement itself only changes once the code is accepted.
  const waiting = setup && !on;
  return <section className={'admin-card security-mfa' + (on ? ' is-on' : '') + (waiting ? ' is-waiting' : '')} aria-labelledby="security-mfa-title">
    <div className="security-mfa-head">
      <div className="security-mfa-copy">
        <h2 id="security-mfa-title">{copy.mfaTitle}</h2>
        <p id="security-mfa-help">{copy.mfaExplain}</p>
      </div>
      <button className="switch is-icon" id="security-mfa-switch" type="button" role="switch" aria-checked={on || waiting}
        aria-labelledby="security-mfa-title" aria-describedby="security-mfa-state" aria-expanded={!on && !verified ? setup : undefined}
        aria-controls={!on && !verified ? 'security-mfa-setup' : undefined}
        disabled={pending} aria-busy={pending ? 'true' : undefined} onClick={toggle}><span className="switch-thumb" /></button>
    </div>
    <p className="security-mfa-state" id="security-mfa-state" aria-live="polite">
      <span className="security-mfa-dot" aria-hidden="true" />
      {pending ? copy.mfaSaving : on ? copy.mfaStateOn : waiting ? copy.mfaStateWaiting : copy.mfaStateOff}
    </p>
    {verified && !on ? <p className="security-mfa-note">{copy.mfaVerified}</p> : null}
    {setup && !on ? <div className="security-mfa-setup" id="security-mfa-setup">
      <div className="security-mfa-setup-head">
        <h3>{copy.mfaSetupTitle}</h3>
        <p>{copy.mfaSetupHelp}</p>
      </div>
      <MfaStep copy={mfaCopy} embedded onDone={() => save(true)}
        secondary={<button className="btn btn-ghost" type="button" onClick={() => setSetup(false)}>{copy.mfaCancel}</button>} />
    </div> : null}
    <p className="form-error" id="security-mfa-error" role="alert">{error}</p>
  </section>;
}
