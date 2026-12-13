'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { deleteContactMessage, setContactMessageHandled } from '@/lib/contact/admin-actions';
import { fill } from '@/lib/admin/client/text';
import { ConfirmDialog } from '../ConfirmDialog';
import { RowMenu } from '../RowMenu';

type Copy = AdminDictionary['messages'];

// Mark as handled / new, and delete after a confirmation, from the row's options menu. The menu
// button shows a spinner while waiting.
export function MessageActions({ id, name, handled, copy, menuLabel }: { id: string; name: string; handled: boolean; copy: Copy; menuLabel: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const message = (code: string) => code === 'unauthorized' ? copy.forbidden : copy.error;
  return <div className="inbox-actions">
    <RowMenu label={fill(menuLabel, { name })} busy={pending} items={[
      { key: 'handled', label: handled ? copy.markPending : copy.markHandled, disabled: pending, onSelect: () => start(async () => {
        setError('');
        const result = await setContactMessageHandled(id, !handled).catch(() => ({ ok: false as const, code: 'failed' as const }));
        if (result.ok) router.refresh(); else setError(message(result.code));
      }) },
      { key: 'delete', label: copy.delete, danger: true, disabled: pending, onSelect: () => setConfirming(true) },
    ]} />
    <p className="form-error" role="alert">{error}</p>
    {confirming ? <ConfirmDialog id={'delete-message-' + id} title={copy.deleteTitle} text={fill(copy.deleteText, { name })}
      cancel={copy.cancel} confirm={copy.delete} waiting={copy.deleting} action={() => deleteContactMessage(id)}
      message={(result) => message(result.code)} close={() => setConfirming(false)}
      done={() => { setConfirming(false); router.refresh(); }} /> : null}
  </div>;
}
