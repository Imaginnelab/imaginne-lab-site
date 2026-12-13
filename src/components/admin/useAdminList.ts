'use client';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { searchTerm } from '@/lib/search';
import type { AdminPage } from '@/lib/admin/queries';
import { ADMIN_PAGE, type ListInput } from '@/lib/admin/schemas';
import type { ReadResult } from '@/lib/admin/client/read-actions';

// One page of an admin list at a time (twenty rows), with the search applied. Every change
// (search, another page, a reload after saving) asks the authenticated reader for that page;
// a reply that arrives after a newer request is ignored.
export function useAdminList<Row extends { id: string }>(initial: AdminPage<Row> | null, reader: (input: ListInput) => Promise<ReadResult<Row>>) {
  const [state, setState] = useState(() => ({
    rows: initial?.rows ?? [], total: initial?.total ?? 0, page: 1, term: '', loading: false, failed: initial === null,
  }));
  const latest = useRef(state);
  const version = useRef(0);
  const alive = useRef(true);
  const lastInitial = useRef(initial);
  useEffect(() => { alive.current = true; return () => { alive.current = false; version.current++; }; }, []);
  const update = useCallback((next: typeof state) => { latest.current = next; if (alive.current) setState(next); }, []);
  useEffect(() => {
    if (lastInitial.current === initial) return;
    lastInitial.current = initial;
    // A server refresh after a change brings the first page again: take it only when that is
    // what is on screen, so another page or a search is not replaced by it.
    const frame = requestAnimationFrame(() => {
      if (initial && !latest.current.term && latest.current.page === 1) {
        version.current++;
        update({ ...latest.current, rows: initial.rows, total: initial.total, loading: false, failed: false });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [initial, update]);
  const load = useCallback((page: number, term = latest.current.term): Promise<void> => {
    const stamp = ++version.current;
    update({ ...latest.current, page, term, loading: true, failed: false });
    return new Promise<void>((resolve) => {
      startTransition(async () => {
        try {
          let target = page;
          let result = await reader({ offset: (target - 1) * ADMIN_PAGE, limit: ADMIN_PAGE, search: term });
          // The last page can empty out (the last row was deleted): show the page before it.
          if (result.ok && !result.page.rows.length && result.page.total > 0 && target > 1) {
            target = Math.max(1, Math.ceil(result.page.total / ADMIN_PAGE));
            result = await reader({ offset: (target - 1) * ADMIN_PAGE, limit: ADMIN_PAGE, search: term });
          }
          if (stamp !== version.current || !alive.current) return;
          if (!result.ok) { update({ ...latest.current, loading: false, failed: true }); return; }
          update({ ...latest.current, rows: result.page.rows, total: result.page.total, page: target, loading: false, failed: false });
        } catch { if (stamp === version.current && alive.current) update({ ...latest.current, loading: false, failed: true }); }
        finally { resolve(); }
      });
    });
  }, [reader, update]);
  const pages = Math.max(1, Math.ceil(state.total / ADMIN_PAGE));
  const search = useCallback((term: string) => load(1, searchTerm(term)), [load]);
  const reload = useCallback(() => load(latest.current.page), [load]);
  const go = useCallback((page: number) => load(page), [load]);
  const retry = reload;
  const remove = useCallback((id: string) => update({ ...latest.current, rows: latest.current.rows.filter((row) => row.id !== id), total: Math.max(0, latest.current.total - 1) }), [update]);
  const replaceRow = useCallback((row: Row) => update({ ...latest.current, rows: latest.current.rows.map((item) => item.id === row.id ? row : item) }), [update]);
  return { ...state, pages, search, reload, go, retry, remove, replaceRow };
}
