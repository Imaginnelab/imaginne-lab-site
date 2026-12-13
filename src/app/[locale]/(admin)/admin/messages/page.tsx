import { notFound, redirect } from 'next/navigation';
import { intlLocale, isLocale, localePath } from '@/i18n/config';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { requireAdminPage } from '@/lib/admin/guard';
import { INBOX_PAGE, inboxPageSchema, listContactMessages } from '@/lib/contact/admin';
import { AdminSectionNav } from '@/components/admin/AdminSections';
import { MessageActions } from '@/components/admin/messages/MessageActions';
import { Pager } from '@/components/navigation/Pager';
import { fill } from '@/lib/admin/client/text';
import '@/styles/orders.css';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ page?: string | string[] }> };

// A message longer than this opens in full below a short start.
const SHORT = 180;

// Messages sent with the contact form, newest first, twenty per page, one row each.
export default async function AdminMessagesPage({ params, searchParams }: Props) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  if (!isLocale(locale)) notFound();
  // The layout already refuses visitors; a page must not depend on that alone.
  await requireAdminPage(locale);
  const page = inboxPageSchema.parse(query.page);
  const [t, result] = await Promise.all([getAdminDictionary(locale), listContactMessages(page)]);
  const search = (to: number) => (to > 1 ? '?page=' + to : '');
  const href = (to: number) => localePath(locale, '/admin/messages') + search(to);
  if (!result.ok && result.error === 'signIn') redirect(localePath(locale));
  if (!result.ok && result.error === 'range') redirect(localePath(locale, '/admin/messages'));
  if (result.ok && page > result.pages) redirect(localePath(locale, '/admin/messages') + search(result.pages));
  const copy = t.messages;
  const date = new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });
  const language = (value: string) => t.products.languages[value as keyof typeof t.products.languages] ?? value;
  return <article className="orders-page admin-orders-page inbox-page wrap">
    <AdminSectionNav locale={locale} current="messages" />
    <h1>{copy.title}</h1>
    <p className="orders-intro">{copy.intro}{result.ok && result.pending ? <> · <strong>{(result.pending === 1 ? copy.countOne : fill(copy.count, { n: result.pending }))}</strong></> : null}</p>
    {!result.ok ? <p className="inbox-notice" role="alert">{result.error === 'schema' ? copy.schemaMissing : copy.loadError}</p>
      : !result.messages.length ? <div className="inbox-empty"><h2>{copy.empty}</h2><p>{copy.emptyHelp}</p></div>
      : <div className="data-table-wrap"><table className="data-table inbox-table" aria-label={copy.tableLabel}>
        <thead><tr>
          <th scope="col">{copy.colReceived}</th><th scope="col">{copy.colFrom}</th><th scope="col">{copy.colMessage}</th>
          <th scope="col">{copy.language}</th><th scope="col">{copy.colStatus}</th><th scope="col"><span className="visually-hidden">{copy.colActions}</span></th>
        </tr></thead>
        <tbody>{result.messages.map((message) => <tr key={message.id} className={'inbox-row' + (message.handled ? ' is-handled' : '')}>
          <td data-label={copy.colReceived} className="inbox-date"><time dateTime={message.createdAt}>{date.format(new Date(message.createdAt))}</time></td>
          <th scope="row" className="data-table-title inbox-from"><span className="inbox-name">{message.name}</span>
            <a href={'mailto:' + encodeURIComponent(message.email).replace(/%40/g, '@')}>{message.email}</a>
            {message.phone ? <a href={'tel:' + message.phone.replace(/[^0-9+]/g, '')}>{message.phone}</a> : null}</th>
          <td data-label={copy.colMessage} className="inbox-text">{message.message.length > SHORT
            ? <details><summary><span className="inbox-text-start">{message.message.slice(0, SHORT).trimEnd()}…</span> <span className="inbox-more">{copy.readMore}</span></summary><p>{message.message}</p></details>
            : message.message}</td>
          <td data-label={copy.language}>{language(message.locale)}</td>
          <td data-label={copy.colStatus}><span className={'status-pill inbox-badge ' + (message.handled ? 'is-on is-handled' : 'is-wait')}>{message.handled ? copy.handled : copy.pending}</span></td>
          <td className="data-table-action"><MessageActions id={message.id} name={message.name} handled={message.handled} copy={copy} menuLabel={t.interface.rowActions} /></td>
        </tr>)}</tbody>
      </table></div>}
    {result.ok ? <Pager copy={t.pager} page={page} pages={result.pages} total={result.total} size={INBOX_PAGE}
      previous={page > 1 ? { href: href(page - 1) } : null} next={page < result.pages ? { href: href(page + 1) } : null} /> : null}
  </article>;
}
