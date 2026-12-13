'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { startMfa, verifyMfa, type MfaStart } from '@/lib/auth/mfa';

type Copy = AdminDictionary['mfa'];

// Second step for administrators: shows the QR code the first time (enrollment), then asks for the
// 6-digit code. On success the session is at aal2 and the dashboard opens, or, inside another
// screen (the security page), onDone takes over.
export function MfaStep({ copy, next = '', onDone, onReady, embedded = false, secondary }: {
  copy: Copy; next?: string; onDone?: () => Promise<void>; onReady?: () => void; embedded?: boolean; secondary?: ReactNode;
}) {
  const router = useRouter();
  const [step, setStep] = useState<MfaStart | null>(null);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const load = () => start(async () => {
    setError('');
    const result = await startMfa().catch(() => ({ ok: false as const, error: 'unavailable' as const }));
    setStep(result);
    if (!result.ok) setError(copy.error);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on arrival
  useEffect(load, []);
  useEffect(() => { if (step?.ok) input.current?.focus(); }, [step]);
  // Ready once the answer is on screen, the QR code drawn: whoever shows this step may wait for it.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!step) return;
    let live = true;
    const image = form.current?.querySelector<HTMLImageElement>('.mfa-qr');
    void (image ? image.decode().catch(() => {}) : Promise.resolve()).then(() => { if (live) onReady?.(); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer
  }, [step]);

  const submit = (form: FormData) => start(async () => {
    if (!step?.ok) return;
    setError('');
    const result = await verifyMfa({ factorId: step.factorId, code: String(form.get('code') ?? '').replace(/\s/g, '') })
      .catch(() => ({ ok: false as const, error: 'unavailable' as const }));
    if (result.ok) {
      if (onDone) { await onDone(); return; }
      router.replace(next); router.refresh(); return;
    }
    setError(result.error === 'rate' ? copy.rate : result.error === 'invalid' ? copy.invalid : copy.error);
    if (input.current) { input.current.value = ''; input.current.focus(); }
  });

  if (!step) return <p className="mfa-loading" role="status" aria-busy="true">{copy.loading}</p>;
  if (!step.ok) return <div className="mfa-step"><p className="form-error" role="alert">{error}</p>
    <button type="button" className="btn btn-primary" disabled={pending} aria-busy={pending || undefined} onClick={load}>{copy.start}</button></div>;
  const Heading = embedded ? 'h3' : 'h2';
  // React posts a form whose action is a function by itself (and never puts the code in the address).
  return <form ref={form} className={'mfa-step' + (embedded ? ' is-embedded' : '')} action={submit}>
    {step.mode === 'enroll' ? <section aria-labelledby="mfa-enroll-title">
      <Heading id="mfa-enroll-title">{copy.enrollTitle}</Heading>
      <p>{copy.enrollHelp}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- an inline SVG data URI from the auth server */}
      <img className="mfa-qr" src={step.qr} alt={copy.qrAlt} width={180} height={180} />
      <p className="mfa-secret"><span>{copy.secret}</span><code>{step.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
    </section> : <p>{copy.verifyHelp}</p>}
    <label className="mfa-code"><span>{copy.code}</span>
      <input ref={input} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required
        aria-invalid={error ? true : undefined} aria-describedby="mfa-error" disabled={pending} />
    </label>
    <p className="form-error" id="mfa-error" role="alert">{error}</p>
    <div className="mfa-actions">
      <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending || undefined}>{pending ? copy.checking : copy.submit}</button>
      {secondary}
    </div>
  </form>;
}
