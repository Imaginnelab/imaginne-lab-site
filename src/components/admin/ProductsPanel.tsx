'use client';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { localePath, type Locale } from '@/i18n/config';
import { NavigationLink } from '@/components/navigation/NavigationLink';
import type { AdminPage, AdminProduct } from '@/lib/admin/queries';
import { deleteProduct, setProductActive } from '@/lib/admin/actions';
import { readProducts } from '@/lib/admin/client/read-actions';
import { failureMessage, fill } from '@/lib/admin/client/text';
import { SUPABASE_URL } from '@/lib/env';
import { formatPrice, imagePaths, imageUrl, localized, viewCount } from '@/lib/products/format';
import { SearchBox } from '@/components/catalogue/SearchBox';
import { ConfirmDialog } from './ConfirmDialog';
import { ListFeedback } from './ListFeedback';
import { useAdminList } from './useAdminList';
import type { PagerCopy } from '@/components/navigation/Pager';
import { usePanel } from './panel-context';
const ProductDialog = dynamic(() => import('./ProductDialog').then((module) => module.ProductDialog));
export function ProductsPanel({ locale, copy, pager, initial, mostViewedId }: {
  locale: Locale; copy: AdminDictionary['products']; pager: PagerCopy; initial: AdminPage<AdminProduct> | null;
  mostViewedId: string | null;
}) {
  const { onCount } = usePanel('products');
  const [star, setStar] = useState(mostViewedId);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setStar(mostViewedId));
    return () => cancelAnimationFrame(frame);
  }, [mostViewedId]);
  const reader = useCallback(async (input: Parameters<typeof readProducts>[0]) => {
    const result = await readProducts(input);
    if (result.ok) { if (!input.search) onCount(result.page.total); if ('mostViewedId' in result) setStar(result.mostViewedId ?? null); }
    return result;
  }, [onCount]);
  const list = useAdminList(initial, reader);
  const [editing, setEditing] = useState<{ row: AdminProduct | null; duplicate: boolean } | null>(null);
  const [deleting, setDeleting] = useState<AdminProduct | null>(null);
  const [notice, setNotice] = useState({ text: '', error: false });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const locked = useRef(false);
  const router = useRouter();
  function saved(message: string) { setEditing(null); setNotice({ text: message, error: false }); router.refresh(); void list.reload(); }
  return <>
    <div className="products-head"><div><h2 id="products-title">{copy.title}</h2><p className="products-sub">{copy.subtitle}</p></div>
      <div className="products-tools" id="products-tools">
        <SearchBox copy={{ open: copy.searchOpen, field: copy.searchField, clear: copy.searchClear, searching: copy.searching, noResults: copy.noResults }} onSearch={list.search} />
        <button className="btn btn-primary btn-sm" id="product-new" type="button" disabled={pending} onClick={() => setEditing({ row: null, duplicate: false })}>{copy.add}</button>
      </div></div>
    <p className={'products-notice' + (notice.error ? ' is-error' : '')} role="status" aria-live="polite">{notice.text}</p>
    <ListFeedback size={list.rows.length} term={list.term} loading={list.loading} failed={list.failed} page={list.page} pages={list.pages} total={list.total}
      go={list.go} retry={list.retry} copy={copy} pager={pager}>
      {list.rows.length ? <div className="data-table-wrap"><table className="data-table products-table" aria-label={copy.tableLabel} aria-busy={list.loading ? 'true' : undefined}>
        <thead><tr>
          <th scope="col" className="is-photo">{copy.colPhoto}</th><th scope="col">{copy.colName}</th><th scope="col" className="is-number">{copy.colPrice}</th>
          <th scope="col" className="is-number">{copy.colPhotos}</th><th scope="col" className="is-number">{copy.colViews}</th><th scope="col" className="is-number">{copy.colOrder}</th>
          <th scope="col">{copy.colStatus}</th><th scope="col"><span className="visually-hidden">{copy.colActions}</span></th>
        </tr></thead>
        <tbody id="products-list" tabIndex={-1}>
        {list.rows.map((row) => {
          const name = localized(row, 'name', locale), count = viewCount(row), photos = imagePaths(row).length, waiting = pending && busyId === row.id;
          return <tr className={'product-row' + (!row.is_active ? ' is-inactive' : '')} key={row.id}>
            <td className="is-photo data-table-photo">
              <NavigationLink href={localePath(locale, '/products/' + row.id)} className="product-thumb-link" aria-label={fill(copy.photoAlt, { name })}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="product-thumb" src={imageUrl(SUPABASE_URL, row.image_path)} alt="" loading="lazy" decoding="async" width={56} height={56} />
              </NavigationLink></td>
            <th scope="row" className="data-table-title"><p className="product-name"><span className="product-name-text">{name}</span>
              {row.is_active && row.id === star ? <span className="product-star" role="img" aria-label={copy.mostViewed}><svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 2.6 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z" /></svg></span> : null}
              {row.model_path ? <span className="product-3d" aria-label={copy.has3d}>{copy.badge3d}</span> : null}</p></th>
            <td className="is-number product-price" data-label={copy.colPrice}>{row.price_cad_cents === null ? copy.onRequest : formatPrice(row.price_cad_cents, locale)}</td>
            <td className="is-number product-photos-count" data-label={copy.colPhotos}>{photos}</td>
            <td className="is-number product-views" data-label={copy.colViews}>{new Intl.NumberFormat(locale).format(count)}</td>
            <td className="is-number product-order" data-label={copy.colOrder}>{row.sort_order}</td>
            <td className="product-status" data-label={copy.colStatus}><span className={'status-pill ' + (row.is_active ? 'is-on' : 'is-off')}>{row.is_active ? copy.active : copy.inactive}</span></td>
            <td className="data-table-action"><div className="product-actions">
              <button className="btn btn-ghost btn-sm" type="button" disabled={pending} aria-label={fill(copy.editLabel, { name })} onClick={() => setEditing({ row, duplicate: false })}>{copy.edit}</button>
              <button className="btn btn-ghost btn-sm" type="button" disabled={pending} aria-label={fill(copy.duplicateLabel, { name })} onClick={() => setEditing({ row, duplicate: true })}>{copy.duplicate}</button>
              <button className="btn btn-ghost btn-sm" type="button" disabled={pending} aria-label={fill(row.is_active ? copy.deactivateLabel : copy.activateLabel, { name })}
                aria-busy={waiting ? 'true' : undefined} onClick={() => {
                  if (locked.current) return; locked.current = true; setBusyId(row.id);
                  start(async () => {
                    try {
                      const result = await setProductActive(row.id, !row.is_active);
                      if (result.ok) { list.replaceRow({ ...row, is_active: !row.is_active }); setNotice({ text: row.is_active ? copy.deactivated : copy.activated, error: false }); router.refresh(); void list.reload(); }
                      else setNotice({ text: failureMessage(result.code, copy, copy.toggleError), error: true });
                    } catch { setNotice({ text: copy.toggleError, error: true }); }
                    finally { locked.current = false; setBusyId(null); }
                  });
                }}>{row.is_active ? copy.deactivate : copy.activate}</button>
              <button className="btn btn-ghost btn-sm product-delete-btn" type="button" disabled={pending} aria-label={fill(copy.deleteLabel, { name })} onClick={() => setDeleting(row)}>{copy.delete}</button>
            </div></td>
          </tr>;
        })}
        </tbody>
      </table></div> : null}
    </ListFeedback>
    {editing ? <ProductDialog source={editing.row} duplicate={editing.duplicate} locale={locale} copy={copy} close={() => setEditing(null)} done={saved} /> : null}
    {deleting ? <ConfirmDialog id="product-delete" title={copy.deleteTitle} text={fill(copy.deleteText, { name: localized(deleting, 'name', locale) })} cancel={copy.cancel} confirm={copy.delete} waiting={copy.deleting}
      action={() => deleteProduct(deleting.id)} message={(result) => failureMessage(result.code, copy, copy.deleteError)} close={() => setDeleting(null)}
      done={() => { list.remove(deleting.id); if (!list.term) onCount(Math.max(0, list.total - 1)); setDeleting(null); setNotice({ text: copy.deleted, error: false }); router.refresh(); void list.reload(); }} /> : null}
  </>;
}
