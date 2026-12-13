'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { MfaStep } from '@/components/admin/mfa/MfaStep';
import { setAdminMfaRequired } from '@/lib/admin/mfa-policy-actions';

type Copy = AdminDictionary['security'];

function ShieldIcon({ on }: { on: boolean }) {
  return <svg className="mfa-accordion-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M12 2.8 4.5 5.6v5.6c0 4.7 3.1 8.6 7.5 10 4.4-1.4 7.5-5.3 7.5-10V5.6z" />
    {on ? <path className="mfa-accordion-check" d="m8.6 12.2 2.4 2.4 4.6-4.8" /> : <path className="mfa-accordion-check" d="M12 8.2v4.4m0 3v.1" />}
  </svg>;
}

// The two-step verification of the admin, on the dashboard, as an accordion: the head shows
// whether it is on, with the switch; the body explains it and holds the authenticator setup.
// Turning it on needs a session that passed the second factor (checked again on the server and
// in the database), so whoever turns it on is never locked out: without one, the switch opens
// the accordion on the setup, and the requirement goes on as soon as the code is accepted.
export function MfaPolicyCard({ required, verified, copy, mfaCopy }: { required: boolean; verified: boolean; copy: Copy; mfaCopy: AdminDictionary['mfa'] }) {
  const [on, setOn] = useState(required);
  const [setup, setSetup] = useState(false);
  const [open, setOpen] = useState(false);
  // Switched on without an authenticator: the QR code and key are being made. The accordion
  // opens only once they are on screen; until then the switch spins.
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const router = useRouter();

  // Once unfolded, the code field takes the focus (as soon as it is enabled: the step may still
  // be finishing its first request for a frame or two).
  useEffect(() => {
    if (!open || !setup || preparing) return;
    let frame = 0, tries = 0;
    const focus = () => {
      const field = document.querySelector<HTMLInputElement>('#security-mfa-setup input[name="code"]');
      if (field && !field.disabled) { field.focus(); return; }
      if (++tries < 60) frame = requestAnimationFrame(focus);
    };
    focus();
    return () => cancelAnimationFrame(frame);
  }, [open, setup, preparing]);

  async function save(next: boolean) {
    setError('');
    const result = await setAdminMfaRequired(next).catch(() => ({ ok: false as const, code: 'failed' as const }));
    if (result.ok) { setOn(result.required); setSetup(false); router.refresh(); return; }
    setError(result.code === 'needsFactor' ? copy.mfaNeedsFactor : copy.mfaError);
    setOpen(true);
  }
  function toggle() {
    if (pending) return;
    if (!on && !verified) { setError(''); if (setup) { setSetup(false); setOpen(false); } else { setSetup(true); setPreparing(true); } return; }
    setOpen(true);
    start(() => save(!on));
  }

  // While the setup is open the switch already shows "on", waiting for the code; "Not now"
  // puts it back and folds the accordion. The requirement itself only changes once the code is accepted.
  const waiting = setup && !on;
  const busy = pending || preparing;
  const chip = on ? copy.mfaChipOn : preparing ? copy.mfaChipPreparing : waiting ? copy.mfaChipWaiting : copy.mfaChipOff;
  return <section className={'mfa-accordion security-mfa' + (on ? ' is-on' : '') + (waiting ? ' is-waiting' : '') + (preparing ? ' is-preparing' : '') + (open ? ' is-open' : '')} aria-labelledby="security-mfa-title">
    <div className="mfa-accordion-head">
      <button className="mfa-accordion-toggle" type="button" id="security-mfa-toggle" aria-expanded={open} aria-controls="security-mfa-body"
        aria-label={copy.mfaToggle} onClick={() => setOpen(!open)}>
        <ShieldIcon on={on} />
        <span className="mfa-accordion-title"><span id="security-mfa-title" className="mfa-accordion-name">{copy.mfaTitle}</span>
          <span className="mfa-accordion-chip"><span className="security-mfa-dot" aria-hidden="true" />{chip}</span></span>
        <svg className="mfa-accordion-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <button className="switch is-icon" id="security-mfa-switch" type="button" role="switch" aria-checked={on || waiting}
        aria-labelledby="security-mfa-title" aria-describedby="security-mfa-state" aria-expanded={!on && !verified ? setup : undefined}
        aria-controls={!on && !verified ? 'security-mfa-setup' : undefined}
        disabled={busy} aria-busy={busy ? 'true' : undefined} onClick={toggle}><span className="switch-thumb" /></button>
    </div>
    <div className="mfa-accordion-body" id="security-mfa-body" inert={!open}>
      <div className="mfa-accordion-inner">
        <p id="security-mfa-help" className="mfa-accordion-explain">{copy.mfaExplain}</p>
        <p className="security-mfa-state" id="security-mfa-state" aria-live="polite">
          <span className="security-mfa-dot" aria-hidden="true" />
          {pending ? copy.mfaSaving : on ? copy.mfaStateOn : preparing ? copy.mfaStatePreparing : waiting ? copy.mfaStateWaiting : copy.mfaStateOff}
        </p>
        {verified && !on ? <p className="security-mfa-note">{copy.mfaVerified}</p> : null}
        {setup && !on ? <div className="security-mfa-setup" id="security-mfa-setup">
          <div className="security-mfa-setup-head">
            <h3>{copy.mfaSetupTitle}</h3>
            <p>{copy.mfaSetupHelp}</p>
          </div>
          <MfaStep copy={mfaCopy} embedded onDone={() => save(true)} onReady={() => { setPreparing(false); setOpen(true); }}
            secondary={<button className="btn btn-ghost" type="button" onClick={() => { setSetup(false); setOpen(false); setPreparing(false); }}>{copy.mfaCancel}</button>} />
        </div> : null}
        <p className="form-error" id="security-mfa-error" role="alert">{error}</p>
      </div>
    </div>
  </section>;
}
