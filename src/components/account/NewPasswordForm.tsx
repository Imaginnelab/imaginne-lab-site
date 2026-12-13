'use client';

import { type FormEvent, useRef, useState, useTransition } from 'react';
import type { AccountDictionary } from '@/i18n/account-dictionaries';
import { updatePassword } from '@/lib/auth/actions';

type Props = { copy: AccountDictionary['page']; messages: AccountDictionary['account']; email: string; storeHref: string };

// The new password form of the reset page. An account with a second factor is asked for its
// 6-digit code only when the server says so.
export function NewPasswordForm({ copy, messages, email, storeHref }: Props) {
  const [message, setMessage] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const target = event.currentTarget;
    const confirm = target.elements.namedItem('confirm') as HTMLInputElement;
    const password = target.elements.namedItem('password') as HTMLInputElement;
    if (password.value !== confirm.value) {
      confirm.setCustomValidity(messages.mismatch);
      target.reportValidity();
      return;
    }
    const data = new FormData(target);
    setMessage('');
    start(async () => {
      const result = await updatePassword(data).catch(() => ({ ok: false as const, message: 'unavailable' as const }));
      if (result.ok) { setDone(true); return; }
      if (result.message === 'mfaCode') {
        setNeedsCode(true);
        requestAnimationFrame(() => (form.current?.elements.namedItem('code') as HTMLInputElement | null)?.focus());
      }
      setMessage(messages[result.message ?? 'generic']);
    });
  }

  if (done) {
    return <div className="account-card-done" role="status">
      <p className="account-card-success">{copy.doneTitle}</p>
      <p className="account-card-text">{copy.doneText}</p>
      <a className="btn btn-primary account-card-action" href={storeHref}>{copy.goStore}</a>
    </div>;
  }

  return <form ref={form} className="account-form" method="post" onSubmit={submit}
    onInput={() => (form.current?.elements.namedItem('confirm') as HTMLInputElement | null)?.setCustomValidity('')}>
    <fieldset disabled={pending}>
      {/* Lets password managers save the new password for the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <label>
        {copy.newPassword}
        <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={1024} required autoFocus />
      </label>
      <label>
        {copy.confirm}
        <input name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={1024} required />
      </label>
      {needsCode ? <label>
        {copy.code}
        <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required className="account-code" />
      </label> : null}
      <button className="btn btn-primary" type="submit" aria-busy={pending || undefined}>{pending ? copy.saving : copy.save}</button>
    </fieldset>
    <p className={'account-form-message' + (message ? ' is-error' : '')} role="status" aria-live="polite">{message}</p>
  </form>;
}
