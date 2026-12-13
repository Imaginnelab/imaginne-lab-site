import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { intlLocale, isLocale, localePath } from '@/i18n/config';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { requireAdminPage } from '@/lib/admin/guard';
import { describeDetails, readSecurityLog, SECURITY_LOG_PAGE } from '@/lib/security/admin-log';
import { AdminSectionNav } from '@/components/admin/AdminSections';
import { Pager } from '@/components/navigation/Pager';
import { z } from '@/lib/zod';
import { fill } from '@/lib/admin/client/text';
import '@/styles/orders.css';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ alerts?: string | string[]; activity?: string | string[] }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

const pageNumber = z.coerce.number().int().min(1).max(500).catch(1);

// Security alerts (blocked sign-ins, rejected or mismatched payments, oversold stock, refunds)
// and the append-only record of what administrators changed, twenty a page each.
export default async function AdminSecurityPage({ params, searchParams }: Props) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  if (!isLocale(locale)) notFound();
  // The layout already refuses visitors; a page must not depend on that alone.
  await requireAdminPage(locale);
  const pages = { alerts: pageNumber.parse(query.alerts), activity: pageNumber.parse(query.activity) };
  const [t, log] = await Promise.all([getAdminDictionary(locale), readSecurityLog(pages)]);
  const search = (next: { alerts: number; activity: number }) => {
    const params = new URLSearchParams();
    if (next.alerts > 1) params.set('alerts', String(next.alerts));
    if (next.activity > 1) params.set('activity', String(next.activity));
    return params.size ? "?" + params.toString() : "";
  };
  const href = (next: { alerts: number; activity: number }) => localePath(locale, '/admin/security') + search(next);
  if (!log.ok && log.error === 'signIn') redirect(localePath(locale));
  if (!log.ok && log.error === 'range') redirect(localePath(locale, '/admin/security'));
  const last = (total: number) => Math.max(1, Math.ceil(total / SECURITY_LOG_PAGE));
  if (log.ok && (pages.alerts > last(log.eventTotal) || pages.activity > last(log.auditTotal))) {
    redirect(localePath(locale, '/admin/security') + search({ alerts: Math.min(pages.alerts, last(log.eventTotal)), activity: Math.min(pages.activity, last(log.auditTotal)) }));
  }
  const copy = t.security;
  const date = new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });
  const kind = (value: string) => (copy.kinds as Record<string, string>)[value] ?? value;
  const action = (value: string) => (copy.actions as Record<string, string>)[value] ?? value;
  const when = (at: string) => <time dateTime={at}>{date.format(new Date(at))}</time>;
  const pager = (table: 'alerts' | 'activity', total: number) => {
    const count = Math.max(1, Math.ceil(total / SECURITY_LOG_PAGE)), page = pages[table];
    return <Pager copy={t.pager} page={page} pages={count} total={total} size={SECURITY_LOG_PAGE}
      previous={page > 1 ? { href: href({ ...pages, [table]: page - 1 }) + '#security-' + table } : null}
      next={page < count ? { href: href({ ...pages, [table]: page + 1 }) + '#security-' + table } : null} />;
  };
  return <article className="orders-page admin-orders-page security-page wrap">
    <AdminSectionNav locale={locale} current="security" />
    <h1>{copy.title}</h1>
    <p className="orders-intro">{copy.intro}{log.ok ? <> · <strong>{fill(copy.recent, { n: log.recent })}</strong></> : null}</p>
    {!log.ok ? <p className="inbox-notice" role="alert">{copy.loadError}</p> : <>
      <section aria-labelledby="security-alerts" className="security-section">
        <h2 id="security-alerts">{copy.alerts}</h2>
        {!log.events.length ? <p>{copy.emptyAlerts}</p> : <div className="data-table-wrap"><table className="data-table security-table">
          <thead><tr><th scope="col">{copy.when}</th><th scope="col">{copy.what}</th><th scope="col">{copy.details}</th></tr></thead>
          <tbody>{log.events.map((event) => <tr key={event.id}>
            <td data-label={copy.when}>{when(event.at)}</td><th scope="row" className="data-table-title">{kind(event.kind)}</th>
            <td data-label={copy.details} className="security-details">{describeDetails(event.details)}</td>
          </tr>)}</tbody>
        </table></div>}
        {pager('alerts', log.eventTotal)}
      </section>
      <section aria-labelledby="security-activity" className="security-section">
        <h2 id="security-activity">{copy.audit}</h2>
        {!log.audit.length ? <p>{copy.emptyAudit}</p> : <div className="data-table-wrap"><table className="data-table security-table">
          <thead><tr><th scope="col">{copy.when}</th><th scope="col">{copy.who}</th><th scope="col">{copy.what}</th><th scope="col">{copy.details}</th></tr></thead>
          <tbody>{log.audit.map((entry) => <tr key={entry.id}>
            <td data-label={copy.when}>{when(entry.at)}</td><td data-label={copy.who}><code>{entry.actor.slice(0, 8)}</code></td>
            <th scope="row" className="data-table-title">{action(entry.action)}{entry.target ? <> · <code>{entry.target}</code></> : null}</th>
            <td data-label={copy.details} className="security-details">{describeDetails(entry.details)}</td>
          </tr>)}</tbody>
        </table></div>}
        {pager('activity', log.auditTotal)}
      </section>
    </>}
  </article>;
}
