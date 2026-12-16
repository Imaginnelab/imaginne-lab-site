import { redirect } from 'next/navigation';
import { intlLocale, localePath, type Locale } from '@/i18n/config';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { INBOX_PAGE, inboxPageSchema, listContactMessages } from '@/lib/contact/admin';
import { MessageActions } from '@/components/admin/messages/MessageActions';
import { Pager } from '@/components/navigation/Pager';
import { fill } from '@/lib/admin/client/text';
import { adminTabHref } from '@/lib/admin/tabs';
import { EmailText } from '@/components/site/EmailText';
import { MessageAttachments } from '@/components/admin/messages/MessageAttachments';

// A message longer than this opens in full below a short start.
const SHORT = 180;

// The Messages tab: messages sent with the contact form, newest first, twenty per page, one row each.
export async function MessagesSection({ locale, query }: { locale: Locale; query: { page?: string | string[] } }) {
  const page = inboxPageSchema.parse(query.page);
  const [t, result] = await Promise.all([getAdminDictionary(locale), listContactMessages(page)]);
  const href = (to: number, anchor = '') => adminTabHref(locale, 'messages', { page: to > 1 ? to : '' }, anchor);
  if (!result.ok && result.error === 'signIn') redirect(localePath(locale));
  // A page past the last one (its messages were deleted meanwhile) goes back to the last that exists.
  const target = !result.ok && result.error === 'range' ? href(1) : result.ok && page > result.pages ? href(result.pages) : '';
  if (target) redirect(target);
  const copy = t.messages;
  const date = new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });
  const language = (value: string) => t.products.languages[value as keyof typeof t.products.languages] ?? value;
  return <div className="orders-page admin-orders-page inbox-page admin-section">
    <h2 className="admin-section-title">{copy.title}</h2>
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
            <a href={'mailto:' + encodeURIComponent(message.email).replace(/%40/g, '@')}><EmailText value={message.email} /></a>
            {message.phone ? <a href={'tel:' + message.phone.replace(/[^0-9+]/g, '')}>{message.phone}</a> : null}</th>
          <td data-label={copy.colMessage} className="inbox-text">{message.message.length > SHORT
            ? <details><summary><span className="inbox-text-start">{message.message.slice(0, SHORT).trimEnd()}…</span> <span className="inbox-more">{copy.readMore}</span></summary><p>{message.message}</p></details>
            : message.message}
            <MessageAttachments items={message.attachments} name={message.name}
              copy={{ photos: copy.photos, openPhoto: copy.openPhoto, previous: copy.previousPhoto, next: copy.nextPhoto, close: copy.closePhoto }} /></td>
          <td data-label={copy.language}>{language(message.locale)}</td>
          <td data-label={copy.colStatus}><span className={'status-pill inbox-badge ' + (message.handled ? 'is-on is-handled' : 'is-wait')}>{message.handled ? copy.handled : copy.pending}</span></td>
          <td className="data-table-action"><MessageActions id={message.id} name={message.name} handled={message.handled} copy={copy} menuLabel={t.interface.rowActions} /></td>
        </tr>)}</tbody>
      </table></div>}
    {result.ok ? <Pager copy={t.pager} page={page} pages={result.pages} total={result.total} size={INBOX_PAGE}
      previous={page > 1 ? { href: href(page - 1, 'admin-tabs') } : null} next={page < result.pages ? { href: href(page + 1, 'admin-tabs') } : null} /> : null}
  </div>;
}
