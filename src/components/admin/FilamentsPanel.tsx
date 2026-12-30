'use client';
import { useCallback, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { Locale } from '@/i18n/config';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import type { AdminPage, AdminFilament } from '@/lib/admin/queries';
import { deleteFilament, setFilamentActive } from '@/lib/admin/actions';
import { readFilaments } from '@/lib/admin/client/read-actions';
import { failureMessage, fill } from '@/lib/admin/client/text';
import { FILAMENT_MATERIALS, filamentName, type FilamentMaterial } from '@/lib/products/filaments';
import { SearchBox } from '@/components/catalogue/SearchBox';
import { ConfirmDialog } from './ConfirmDialog';
import { ListFeedback } from './ListFeedback';
import { useAdminList } from './useAdminList';
import { RowMenu } from './RowMenu';
import type { PagerCopy } from '@/components/navigation/Pager';
import { usePanel } from './panel-context';
const FilamentDialog = dynamic(() => import('./FilamentDialog').then((module) => module.FilamentDialog));

// The studio's filaments: the only colours a buyer can pick for custom colours. Hidden ones stay
// registered but are not offered.
export function FilamentsPanel({ locale, copy, pager, menuLabel, initial }: {
  locale: Locale; copy: AdminDictionary['filaments']; pager: PagerCopy; menuLabel: string; initial: AdminPage<AdminFilament> | null;
}) {
  const { onCount } = usePanel('filaments');
  // One material, or all of them. The list reads it on every page; the tab's count is of all.
  const [material, setMaterial] = useState<FilamentMaterial | null>(null);
  const filter = useRef<FilamentMaterial | null>(null);
  const reader = useCallback(async (input: Parameters<typeof readFilaments>[0]) => {
    const chosen = filter.current;
    const result = await readFilaments(chosen ? { ...input, material: chosen } : input);
    if (result.ok && !input.search && !chosen) onCount(result.page.total);
    return result;
  }, [onCount]);
  // The page the server drew is of every material: it stands only while no material is chosen.
  const [unfiltered, setUnfiltered] = useState(initial);
  if (!material && unfiltered !== initial) setUnfiltered(initial);
  const list = useAdminList(material ? unfiltered : initial, reader);
  const choose = (next: FilamentMaterial | null) => { filter.current = next; setMaterial(next); void list.go(1); };
  const [editing, setEditing] = useState<{ row: AdminFilament | null } | null>(null);
  const [deleting, setDeleting] = useState<AdminFilament | null>(null);
  const [notice, setNotice] = useState({ text: '', error: false });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const locked = useRef(false), router = useRouter();
  return <>
    <div className="products-head"><div><h2 id="filaments-title">{copy.title}</h2><p className="products-sub">{copy.subtitle}</p></div>
      <div className="products-tools" id="filaments-tools">
        <SearchBox copy={{ open: copy.searchOpen, field: copy.searchField, clear: copy.searchClear, searching: copy.searching, noResults: copy.noResults }} onSearch={list.search} />
        <button className="btn btn-primary btn-sm" id="filament-new" type="button" disabled={pending} onClick={() => setEditing({ row: null })}>{copy.add}</button>
      </div></div>
    <div className="filament-filter" role="group" aria-label={copy.filterLabel}>
      {[null, ...FILAMENT_MATERIALS].map((value) => <button key={value ?? 'all'} type="button" className="filament-filter-option"
        aria-pressed={material === value} disabled={list.loading && material !== value} onClick={() => { if (material !== value) choose(value); }}>
        {value ?? copy.filterAll}</button>)}
    </div>
    <p className={'products-notice' + (notice.error ? ' is-error' : '')} role="status" aria-live="polite">{notice.text}</p>
    <ListFeedback size={list.rows.length} term={list.term} loading={list.loading} failed={list.failed} page={list.page} pages={list.pages} total={list.total}
      go={list.go} retry={list.retry} copy={copy} pager={pager}>
      {list.rows.length ? <div className="data-table-wrap"><table className="data-table filaments-table" aria-label={copy.tableLabel} aria-busy={list.loading ? 'true' : undefined}>
        <thead><tr>
          <th scope="col">{copy.colName}</th><th scope="col">{copy.colMaterial}</th><th scope="col">{copy.colHex}</th><th scope="col" className="is-number">{copy.colOrder}</th>
          <th scope="col">{copy.colStatus}</th><th scope="col"><span className="visually-hidden">{copy.colActions}</span></th>
        </tr></thead>
        <tbody id="filaments-list" tabIndex={-1}>
        {list.rows.map((row) => {
          const name = filamentName(row, locale);
          const waiting = pending && busyId === row.id;
          return <tr className={'product-row filament-row' + (row.is_active ? '' : ' is-inactive')} key={row.id}>
            <th scope="row" className="data-table-title"><span className="filament-name">
              <span className="filament-swatch" style={{ background: row.hex }} aria-hidden="true" /><span className="product-name">{name}</span></span></th>
            <td className="filament-material-cell" data-label={copy.colMaterial}><span className="filament-material-tag">{row.material}</span></td>
            <td className="filament-hex" data-label={copy.colHex}><code>{row.hex}</code></td>
            <td className="is-number" data-label={copy.colOrder}>{row.sort_order}</td>
            <td className="product-status" data-label={copy.colStatus}><span className={'status-pill ' + (row.is_active ? 'is-on' : 'is-off')}>{row.is_active ? copy.active : copy.inactive}</span></td>
            <td className="data-table-action"><RowMenu label={fill(menuLabel, { name })} busy={waiting} items={[
              { key: 'edit', label: copy.edit, name: fill(copy.editLabel, { name }), disabled: pending, onSelect: () => setEditing({ row }) },
              { key: 'toggle', label: row.is_active ? copy.deactivate : copy.activate, name: fill(row.is_active ? copy.deactivateLabel : copy.activateLabel, { name }), disabled: pending,
                onSelect: () => { if (locked.current) return; locked.current = true; setBusyId(row.id); start(async () => {
                  try { const result = await setFilamentActive(row.id, !row.is_active);
                    if (result.ok) { list.replaceRow({ ...row, is_active: !row.is_active }); setNotice({ text: row.is_active ? copy.deactivated : copy.activated, error: false }); router.refresh(); void list.reload(); }
                    else setNotice({ text: failureMessage(result.code, copy, copy.toggleError), error: true });
                  } catch { setNotice({ text: copy.toggleError, error: true }); }
                  finally { locked.current = false; setBusyId(null); }
                }); } },
              { key: 'delete', label: copy.delete, name: fill(copy.deleteLabel, { name }), danger: true, disabled: pending, onSelect: () => setDeleting(row) },
            ]} /></td>
          </tr>;
        })}
        </tbody>
      </table></div> : null}
    </ListFeedback>
    {editing ? <FilamentDialog source={editing.row} copy={copy} close={() => setEditing(null)} done={(message) => { setEditing(null); setNotice({ text: message, error: false }); router.refresh(); void list.reload(); }} /> : null}
    {deleting ? <ConfirmDialog id="filament-delete" title={copy.deleteTitle} text={fill(copy.deleteText, { name: filamentName(deleting, locale) })} cancel={copy.cancel} confirm={copy.delete} waiting={copy.deleting}
      action={() => deleteFilament(deleting.id)} message={(result) => failureMessage(result.code, copy, copy.deleteError)} close={() => setDeleting(null)}
      done={() => { list.remove(deleting.id); if (!list.term) onCount(Math.max(0, list.total - 1)); setDeleting(null); setNotice({ text: copy.deleted, error: false }); router.refresh(); void list.reload(); }} /> : null}
  </>;
}
