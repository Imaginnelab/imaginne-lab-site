import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { intlLocale, isLocale, localePath } from '@/i18n/config';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { requireAdminPage } from '@/lib/admin/guard';
import { describeDetails, readSecurityLog } from '@/lib/security/admin-log';
import { BackLink } from '@/components/navigation/BackLink';
import { MfaPolicyCard } from '@/components/admin/security/MfaPolicyCard';
import { fill } from '@/lib/admin/client/text';
import '@/styles/orders.css';
import '@/styles/mfa.css';

type Props = { params: Promise<{ locale: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Security alerts (blocked sign-ins, rejected or mismatched payments, oversold stock, refunds)
// and the append-only record of what administrators changed. The newest fifty of each.
export default async function AdminSecurityPage({ params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  // The layout already refuses visitors; a page must not depend on that alone.
  const admin = await requireAdminPage(locale);
  const [t, log] = await Promise.all([getAdminDictionary(locale), readSecurityLog()]);
  if (!log.ok && log.error === 'signIn') redirect(localePath(locale));
  const copy = t.security;
  const date = new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });
  const kind = (value: string) => (copy.kinds as Record<string, string>)[value] ?? value;
  const action = (value: string) => (copy.actions as Record<string, string>)[value] ?? value;
  const when = (at: string) => <time dateTime={at}>{date.format(new Date(at))}</time>;
  return <article className="orders-page admin-orders-page security-page wrap">
    <BackLink href={localePath(locale, '/admin')} label={copy.back} />
    <h1>{copy.title}</h1>
    <p className="orders-intro">{copy.intro}{log.ok ? <> · <strong>{fill(copy.recent, { n: log.recent })}</strong></> : null}</p>
    <MfaPolicyCard key={String(admin.mfaRequired) + admin.mfa} required={admin.mfaRequired} verified={admin.mfa} copy={copy} mfaCopy={t.mfa} />
    {!log.ok ? <p className="inbox-notice" role="alert">{copy.loadError}</p> : <>
      <section aria-labelledby="security-alerts">
        <h2 id="security-alerts">{copy.alerts}</h2>
        {!log.events.length ? <p>{copy.emptyAlerts}</p> : <div className="security-table-wrap"><table className="security-table">
          <thead><tr><th scope="col">{copy.when}</th><th scope="col">{copy.what}</th><th scope="col">{copy.details}</th></tr></thead>
          <tbody>{log.events.map((event) => <tr key={event.id}>
            <td>{when(event.at)}</td><td>{kind(event.kind)}</td><td className="security-details">{describeDetails(event.details)}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <section aria-labelledby="security-audit">
        <h2 id="security-audit">{copy.audit}</h2>
        {!log.audit.length ? <p>{copy.emptyAudit}</p> : <div className="security-table-wrap"><table className="security-table">
          <thead><tr><th scope="col">{copy.when}</th><th scope="col">{copy.who}</th><th scope="col">{copy.what}</th><th scope="col">{copy.details}</th></tr></thead>
          <tbody>{log.audit.map((entry) => <tr key={entry.id}>
            <td>{when(entry.at)}</td><td><code>{entry.actor.slice(0, 8)}</code></td>
            <td>{action(entry.action)}{entry.target ? <> · <code>{entry.target}</code></> : null}</td>
            <td className="security-details">{describeDetails(entry.details)}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
    </>}
  </article>;
}
