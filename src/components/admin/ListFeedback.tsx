'use client';
import { useRef } from 'react';
import { retryWithFocus } from '@/components/catalogue/retry-focus';
import { Pager, type PagerCopy } from '@/components/navigation/Pager';
import { ADMIN_PAGE } from '@/lib/admin/schemas';
type Copy = { loading: string; loadError: string; empty: string; noResults: string; retry: string };

// What an admin table says around its rows: loading, failure (with a retry), nothing found, and
// the page bar under it. Moving to another page brings the table's top back into view.
export function ListFeedback({ size, term, loading, failed, page, pages, total, go, retry, copy, pager, children }: {
  size: number; term: string; loading: boolean; failed: boolean; page: number; pages: number; total: number;
  go: (page: number) => Promise<void>; retry: () => Promise<void>; copy: Copy; pager: PagerCopy; children: React.ReactNode;
}) {
  const table = (button: HTMLElement) => button.closest('section')?.querySelector<HTMLElement>('.data-table-wrap') ?? null;
  const retryClick = (button: HTMLButtonElement) => retryWithFocus(async () => { await retry(); return true; }, button, () => table(button));
  const move = (to: number, from: HTMLElement | null) => {
    void go(to);
    const top = from && table(from);
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return <>
    <div className="products-state" hidden={size > 0}>
      <p role="status">{loading ? copy.loading : failed ? copy.loadError : term ? copy.noResults.replace('{term}', term) : copy.empty}</p>
      <button className="btn btn-ghost btn-sm" type="button" hidden={!failed} disabled={loading}
        aria-busy={loading ? 'true' : undefined} onClick={(event) => { void retryClick(event.currentTarget); }}>{copy.retry}</button>
    </div>
    {children}
    {size && failed ? <p className="list-error" role="alert">{copy.loadError}
      <button className="btn btn-ghost btn-sm" type="button" disabled={loading} aria-busy={loading ? 'true' : undefined}
        onClick={(event) => { void retryClick(event.currentTarget); }}>{copy.retry}</button></p> : null}
    {size ? <PagerSlot page={page} pages={pages} total={total} loading={loading} copy={pager} move={move} /> : null}
  </>;
}

function PagerSlot({ page, pages, total, loading, copy, move }: {
  page: number; pages: number; total: number; loading: boolean; copy: PagerCopy; move: (to: number, from: HTMLElement | null) => void;
}) {
  const slot = useRef<HTMLDivElement>(null);
  return <div className="list-pager" ref={slot}>
    <Pager copy={copy} page={page} pages={pages} total={total} size={ADMIN_PAGE} busy={loading}
      previous={page > 1 ? { onClick: () => move(page - 1, slot.current) } : null}
      next={page < pages ? { onClick: () => move(page + 1, slot.current) } : null} />
  </div>;
}
