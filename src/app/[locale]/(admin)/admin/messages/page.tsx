import { notFound, redirect } from 'next/navigation';
import { intlLocale, isLocale, localePath } from '@/i18n/config';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { getAdmin } from '@/lib/dal';
import { inboxPageSchema, listContactMessages } from '@/lib/contact/admin';
import { BackLink } from '@/components/navigation/BackLink';
import { NavigationLink } from '@/components/navigation/NavigationLink';
import { MessageActions } from '@/components/admin/messages/MessageActions';
import { fill } from '@/lib/admin/client/text';
import '@/styles/orders.css';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ page?: string | string[] }> };

// Messages sent with the contact form, newest first, twenty per page.
export default async function AdminMessagesPage({ params, searchParams }: Props) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  if (!isLocale(locale)) notFound();
  // The layout already refuses visitors; a page must not depend on that alone.
  if (!(await getAdmin())) redirect(localePath(locale));
  const page = inboxPageSchema.parse(query.page);
  const [t, result] = await Promise.all([getAdminDictionary(locale), listContactMessages(page)]);
  if (!result.ok && result.error === 'signIn') redirect(localePath(locale));
  const copy = t.messages;
  const date = new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });
  const href = (to: number) => localePath(locale, '/admin/messages') + (to > 0 ? '?page=' + to : '');
  return <article className="orders-page admin-orders-page inbox-page wrap">
    <BackLink href={localePath(locale, '/admin')} label={copy.back} />
    <h1>{copy.title}</h1>
    <p className="orders-intro">{copy.intro}{result.ok && result.pending ? <> · <strong>{(result.pending === 1 ? copy.countOne : fill(copy.count, { n: result.pending }))}</strong></> : null}</p>
    {!result.ok ? <p className="inbox-notice" role="alert">{result.error === 'schema' ? copy.schemaMissing : copy.loadError}</p>
      : !result.messages.length ? <div className="inbox-empty"><h2>{copy.empty}</h2><p>{copy.emptyHelp}</p></div>
      : <ol className="inbox-list">
        {result.messages.map((message) => <li key={message.id} className={'order-card inbox-card' + (message.handled ? ' is-handled' : '')}>
          <div className="order-card-head">
            <div><span>{copy.received}</span><strong><time dateTime={message.createdAt}>{date.format(new Date(message.createdAt))}</time></strong></div>
            <div><span>{copy.language}</span><strong>{t.products.languages[message.locale as keyof typeof t.products.languages] ?? message.locale}</strong></div>
            <span className={'inbox-badge' + (message.handled ? ' is-handled' : '')}>{message.handled ? copy.handled : copy.pending}</span>
          </div>
          <div className="inbox-body">
            <h2 className="inbox-name">{message.name}</h2>
            <dl className="inbox-meta">
              <div><dt>{copy.email}</dt><dd><a href={'mailto:' + encodeURIComponent(message.email).replace(/%40/g, '@')}>{message.email}</a></dd></div>
              {message.phone ? <div><dt>{copy.phone}</dt><dd><a href={'tel:' + message.phone.replace(/[^0-9+]/g, '')}>{message.phone}</a></dd></div> : null}
            </dl>
            <p className="inbox-text">{message.message}</p>
            <MessageActions id={message.id} name={message.name} handled={message.handled} copy={copy} />
          </div>
        </li>)}
      </ol>}
    {result.ok ? <nav className="inbox-pages" aria-label={copy.title}>
      {page > 0 ? <NavigationLink className="btn btn-ghost btn-sm" href={href(page - 1)}>{copy.newest}</NavigationLink> : null}
      {result.hasMore ? <NavigationLink className="btn btn-ghost btn-sm" href={href(page + 1)}>{copy.older}</NavigationLink> : null}
    </nav> : null}
  </article>;
}
