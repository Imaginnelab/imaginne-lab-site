import { localePath, type Locale } from '@/i18n/config';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { fill } from '@/lib/admin/client/text';
import { unsentEmailCount } from '@/lib/security/admin-log';

// Top of the dashboard: e-mails that should have gone out and did not (free plan limit reached,
// provider error...), so the team knows and can raise the limit. Nothing when all went out.
export async function EmailAlert({ locale, copy }: { locale: Locale; copy: AdminDictionary['security']['emailAlert'] }) {
  const count = await unsentEmailCount();
  if (!count) return null;
  return <aside className="admin-email-alert" role="alert" aria-labelledby="admin-email-alert-title">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M3 6.5h18v11H3zM3.5 7l8.5 6 8.5-6M12 15.5v.01" />
    </svg>
    <div>
      <p id="admin-email-alert-title" className="admin-email-alert-title">{count === 1 ? copy.one : fill(copy.many, { n: count })}</p>
      <p className="admin-email-alert-text">{copy.text}</p>
    </div>
    <a className="btn btn-dark btn-sm" href={localePath(locale, '/admin') + '?tab=security'}>{copy.link}</a>
  </aside>;
}
