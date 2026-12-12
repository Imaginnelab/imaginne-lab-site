'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { deleteContactMessage, setContactMessageHandled } from '@/lib/contact/admin-actions';
import { fill } from '@/lib/admin/client/text';
import { ConfirmDialog } from '../ConfirmDialog';

type Copy = AdminDictionary['messages'];

// Mark as handled / new, and delete after a confirmation. Buttons show a spinner while waiting.
export function MessageActions({ id, name, handled, copy }: { id: string; name: string; handled: boolean; copy: Copy }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const message = (code: string) => code === 'unauthorized' ? copy.forbidden : copy.error;
  return <div className="inbox-actions">
    <button type="button" className="btn btn-ghost btn-sm" disabled={pending} aria-busy={pending || undefined}
      onClick={() => start(async () => {
        setError('');
        const result = await setContactMessageHandled(id, !handled).catch(() => ({ ok: false as const, code: 'failed' as const }));
        if (result.ok) router.refresh(); else setError(message(result.code));
      })}>{pending ? copy.saving : handled ? copy.markPending : copy.markHandled}</button>
    <button type="button" className="btn btn-ghost btn-sm inbox-delete" disabled={pending} onClick={() => setConfirming(true)}>{copy.delete}</button>
    <p className="form-error" role="alert">{error}</p>
    {confirming ? <ConfirmDialog id={'delete-message-' + id} title={copy.deleteTitle} text={fill(copy.deleteText, { name })}
      cancel={copy.cancel} confirm={copy.delete} waiting={copy.deleting} action={() => deleteContactMessage(id)}
      message={(result) => message(result.code)} close={() => setConfirming(false)}
      done={() => { setConfirming(false); router.refresh(); }} /> : null}
  </div>;
}
