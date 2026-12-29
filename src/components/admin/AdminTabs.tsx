'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { fill } from '@/lib/admin/client/text';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import type { Locale } from '@/i18n/config';
import { loadAdminSection } from '@/lib/admin/section-actions';
import { adminTabKeys, isAdminSection, type AdminSectionName, type AdminTabName } from '@/lib/admin/tabs';
import { PanelContext, type PanelName } from './panel-context';

type Copy = Pick<AdminDictionary['interface'], 'tabs' | 'tabProducts' | 'tabCoupons' | 'tabFilaments' | 'tabCount' | 'tabLoading' | 'tabFailed' | 'tabRetry'>;
export type SectionTab = { name: AdminSectionName; label: string; note: string; count: ReactNode };
// A list kept from an earlier drawing stays on screen while a newer one is on its way.
type Loaded = Partial<Record<AdminSectionName, { status: 'loading' | 'failed' | 'ready' | 'stale'; node?: ReactNode }>>;

// Every part of the admin is a tab of this one page. Products, Coupons and Filaments are lists of the
// browser; the others are drawn on the server the first time they are opened, then kept, so
// coming back to a tab is instant. The page never changes: only the query string follows the tab.
export function AdminTabs({ copy, locale, initial, initialCounts, products, coupons, filaments, sections, section, drawing }: {
  copy: Copy; locale: Locale; initial: AdminTabName; initialCounts: { products: number | null; coupons: number | null; filaments: number | null };
  products: ReactNode; coupons: ReactNode; filaments: ReactNode; sections: SectionTab[];
  // The tab the server already drew, from the query string of this request.
  section: { name: AdminSectionName; node: ReactNode } | null;
  // Changes with every drawing of the page on the server, even one that drew no list.
  drawing: string;
}) {
  const names: AdminTabName[] = ['products', 'coupons', 'filaments', ...sections.map((tab) => tab.name)];
  const [selected, setSelected] = useState<AdminTabName>(initial);
  const [counts, setCounts] = useState(initialCounts);
  const [loaded, setLoaded] = useState<Loaded>(() => (section ? { [section.name]: { status: 'ready', node: section.node } } : {}));
  // A new drawing from the server (a page of the list, a filter, a refresh after a change) replaces
  // the one kept. The other lists kept may be out of date from then on: each is drawn again when shown.
  const [drawn, setDrawn] = useState(drawing);
  if (drawn !== drawing) {
    setDrawn(drawing);
    setLoaded((before) => {
      const next: Loaded = {};
      for (const [name, state] of Object.entries(before) as [AdminSectionName, NonNullable<Loaded[AdminSectionName]>][]) {
        next[name] = state.status === 'ready' ? { status: 'stale', node: state.node } : state;
      }
      if (section) next[section.name] = { status: 'ready', node: section.node };
      return next;
    });
  }
  const bar = useRef<HTMLDivElement>(null);
  const buttons = useRef<Partial<Record<AdminTabName, HTMLButtonElement | null>>>({});
  const panels = useRef<Partial<Record<AdminTabName, HTMLElement | null>>>({});
  const current = useRef<AdminTabName>(initial);
  const loading = useRef(new Set<AdminSectionName>());
  const transition = useRef<{ skipTransition(): void; ready: Promise<void>; finished: Promise<void> } | null>(null);
  const publish = useCallback((name: PanelName, count: number) => setCounts((before) => ({ ...before, [name]: count })), []);
  const productCount = initialCounts.products, couponCount = initialCounts.coupons, filamentCount = initialCounts.filaments;
  useEffect(() => {
    const frame = requestAnimationFrame(() => setCounts({ products: productCount, coupons: couponCount, filaments: filamentCount }));
    return () => cancelAnimationFrame(frame);
  }, [productCount, couponCount, filamentCount]);

  // The list of a server tab, asked for once; a failure can be tried again.
  const load = useCallback((name: AdminSectionName) => {
    if (loading.current.has(name)) return;
    loading.current.add(name);
    setLoaded((before) => ({ ...before, [name]: { status: 'loading', node: before[name]?.node } }));
    const search = new URLSearchParams(location.search);
    const params = Object.fromEntries(adminTabKeys[name].flatMap((key) => (search.get('tab') === name && search.get(key) ? [[key, search.get(key)!]] : [])));
    loadAdminSection({ locale, tab: name, params })
      .then((node) => setLoaded((before) => ({ ...before, [name]: node ? { status: 'ready', node } : { status: 'failed', node: before[name]?.node } })))
      .catch(() => setLoaded((before) => ({ ...before, [name]: { status: 'failed', node: before[name]?.node } })))
      .finally(() => loading.current.delete(name));
  }, [locale]);

  function select(name: AdminTabName, focus = false) {
    const previous = current.current;
    if (previous === name) { if (focus) buttons.current[name]?.focus(); return; }
    // The new tab shows at once; a list not loaded yet shows that it is loading in its place.
    if (isAdminSection(name) && (!loaded[name] || loaded[name].status === 'stale')) load(name);
    const back = names.indexOf(name) < names.indexOf(previous);
    const show = () => { current.current = name; flushSync(() => setSelected(name)); };
    transition.current?.skipTransition();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && document.startViewTransition) {
      document.documentElement.dataset.tabs = back ? 'back' : 'forward';
      const pending = document.startViewTransition(show);
      transition.current = pending;
      void pending.ready.catch(() => {});
      void pending.finished.catch(() => {}).finally(() => { if (transition.current === pending) { transition.current = null; delete document.documentElement.dataset.tabs; } });
    } else {
      show();
      const panel = panels.current[name];
      if (panel && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        panel.classList.remove('admin-panel-in', 'admin-panel-in-back'); void panel.offsetWidth;
        panel.classList.add(back ? 'admin-panel-in-back' : 'admin-panel-in');
      }
    }
    if (focus) buttons.current[name]?.focus();
    // The address follows the tab, so a reload or a shared link opens it; the state of the list
    // left behind is dropped, the state of the one shown is kept.
    try {
      const search = new URLSearchParams(location.search), next = new URLSearchParams();
      if (name !== 'products') next.set('tab', name);
      if ((search.get('tab') ?? 'products') === name) for (const key of adminTabKeys[name]) { const value = search.get(key); if (value) next.set(key, value); }
      history.replaceState(history.state, '', location.pathname + (next.size ? '?' + next.toString() : ''));
    } catch { /* The tab remains usable. */ }
  }
  // The list in view went out of date (a change was saved, the session was checked again): draw it again.
  const stale = isAdminSection(selected) && loaded[selected]?.status === 'stale';
  useEffect(() => { if (stale && isAdminSection(selected)) load(selected); }, [stale, selected, load]);
  const selectRef = useRef(select);
  useEffect(() => { selectRef.current = select; });
  useEffect(() => {
    const element = bar.current;
    const place = () => {
      const button = buttons.current[current.current];
      if (element && button) { element.style.setProperty('--tab-x', button.offsetLeft + 'px'); element.style.setProperty('--tab-w', button.offsetWidth + 'px'); }
    };
    // Links of the earlier dashboard named the tab after a #.
    const legacy = location.hash === '#coupons' ? 'coupons' : null;
    let frame = requestAnimationFrame(() => { if (legacy) selectRef.current(legacy); place(); element?.classList.add('is-ready'); });
    const observer = window.ResizeObserver ? new ResizeObserver(place) : null;
    if (element) observer?.observe(element);
    Object.values(buttons.current).forEach((button) => { if (button) observer?.observe(button); });
    window.addEventListener('resize', place, { passive: true });
    return () => { cancelAnimationFrame(frame); frame = 0; observer?.disconnect(); window.removeEventListener('resize', place); transition.current?.skipTransition(); transition.current = null; delete document.documentElement.dataset.tabs; };
  }, []);
  useEffect(() => {
    const button = buttons.current[selected], element = bar.current;
    if (button && element) { element.style.setProperty('--tab-x', button.offsetLeft + 'px'); element.style.setProperty('--tab-w', button.offsetWidth + 'px'); }
    // Keep the chosen tab in view when the bar scrolls sideways on a small screen.
    if (element && button && element.scrollWidth > element.clientWidth) button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, counts]);

  const label = (name: AdminTabName) => name === 'products' ? copy.tabProducts : name === 'coupons' ? copy.tabCoupons : name === 'filaments' ? copy.tabFilaments : sections.find((tab) => tab.name === name)!.label;
  const panel = (name: AdminSectionName) => {
    const state = loaded[name];
    if (state?.node && state.status !== 'failed') return state.node;
    if (state?.status === 'failed') return <div className="admin-panel-state" role="alert"><p>{fill(copy.tabFailed, { label: label(name) })}</p>
      <button type="button" className="btn btn-ghost" onClick={() => load(name)}>{copy.tabRetry}</button></div>;
    return <AdminPanelLoading label={fill(copy.tabLoading, { label: label(name) })} />;
  };
  return <PanelContext.Provider value={{ active: selected, publish }}>
    <div className="admin-tabs" ref={bar}>
      <div className="admin-tabs-group" id="admin-tabs" role="tablist" aria-label={copy.tabs}
        onKeyDown={(event) => {
          const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="tab"]') : null;
          const index = names.indexOf(button?.dataset.tab as AdminTabName);
          if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
          const last = names.length - 1;
          const destination: Record<string, number> = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last };
          if (!(event.key in destination)) return;
          event.preventDefault(); select(names[destination[event.key]], true);
        }}>
        {names.map((name) => {
          const text = label(name), tab = sections.find((item) => item.name === name);
          const count = name === 'products' || name === 'coupons' || name === 'filaments' ? counts[name] : null;
          const number = count === null ? '' : new Intl.NumberFormat(locale).format(count);
          const note = tab ? tab.note || undefined : count === null ? undefined : fill(copy.tabCount, { label: text, n: number });
          return <button key={name} ref={(element) => { buttons.current[name] = element; }} className="admin-tab" id={'tab-' + name} type="button" role="tab"
            data-tab={name} aria-controls={name} aria-selected={selected === name} tabIndex={selected === name ? 0 : -1}
            aria-label={note} onClick={() => select(name)}>
            <span className="admin-tab-label" data-label={text}><span>{text}</span></span>
            {tab ? tab.count : <span className="admin-tab-count" hidden={count === null}>{number}</span>}
          </button>;
        })}
      </div>
    </div>
    <section className="products admin-panel" id="products" role="tabpanel" aria-labelledby="tab-products" hidden={selected !== 'products'} ref={(element) => { panels.current.products = element; }}>{products}</section>
    <section className="products coupons admin-panel" id="coupons" role="tabpanel" aria-labelledby="tab-coupons" hidden={selected !== 'coupons'} ref={(element) => { panels.current.coupons = element; }}>{coupons}</section>
    <section className="products filaments admin-panel" id="filaments" role="tabpanel" aria-labelledby="tab-filaments" hidden={selected !== 'filaments'} ref={(element) => { panels.current.filaments = element; }}>{filaments}</section>
    {sections.map(({ name }) => <section key={name} className="admin-panel" id={name} role="tabpanel" aria-labelledby={'tab-' + name}
      aria-busy={loaded[name]?.status === 'loading' || undefined} hidden={selected !== name} ref={(element) => { panels.current[name] = element; }}>
      {selected === name || loaded[name] ? panel(name) : null}
    </section>)}
  </PanelContext.Provider>;
}

// A tab whose list is on its way: the shape of a table, and a spinner with what is loading.
export function AdminPanelLoading({ label }: { label: string }) {
  return <div className="admin-panel-loading" role="status">
    <p className="admin-panel-loading-text"><span className="admin-panel-spinner" aria-hidden="true" />{label}</p>
    <div className="admin-panel-skeleton" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <span key={index} />)}</div>
  </div>;
}
