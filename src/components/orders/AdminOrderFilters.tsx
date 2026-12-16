'use client';
import Form from 'next/form';
import { useEffect, useRef, useState } from 'react';
import { NavigationLink } from '@/components/navigation/NavigationLink';
import type { Locale } from '@/i18n/config';
import { adminTabHref } from '@/lib/admin/tabs';
import type { OrderDictionary } from '@/i18n/order-dictionaries';
import { orderFilterStatuses, type AdminOrderFilters as FilterValues } from '@/lib/orders/filters';

type Copy = OrderDictionary['admin']['filters'];

function FilterIcon() {
  return <svg className="filter-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.5 5h17l-6.75 8v5.5l-3.5 1.75V13z" /></svg>;
}

// A filter button that opens the options in a panel from the right, like the cart. The icon is
// filled while a filter is on; the dates in use stay listed beside it with a way to clear. The
// stages picked show in the quick filter under the title (OrderStatusFilter).
export function AdminOrderFilters({ locale, values, copy, labels, dates }: {
  locale: Locale; values: FilterValues; copy: Copy; labels: OrderDictionary['status']; dates: { from: string; to: string };
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = (values.status.length ? 1 : 0) + (values.from ? 1 : 0) + (values.to ? 1 : 0);
  const name = active === 0 ? copy.open : active === 1 ? copy.openOne : copy.openMany.replace('{n}', String(active));
  useEffect(() => {
    const element = dialog.current;
    if (!element || !open) return;
    const overflow = document.body.style.overflow;
    const button = trigger.current;
    element.showModal();
    document.body.style.overflow = 'hidden';
    element.querySelector<HTMLElement>('input:not([type="hidden"])')?.focus();
    return () => { element.close(); document.body.style.overflow = overflow; if (button?.isConnected) button.focus({ preventScroll: true }); };
  }, [open]);
  const chips = [
    values.from ? copy.fromShort.replace('{date}', dates.from) : '',
    values.to ? copy.toShort.replace('{date}', dates.to) : '',
  ].filter(Boolean);
  return <div className="order-filter-bar">
    {active ? <p className="order-filter-chips">{chips.length ? <span>{copy.active}</span> : null}{chips.map((chip) => <span className="order-filter-chip" key={chip}>{chip}</span>)}
      <NavigationLink className="order-filter-clear" href={adminTabHref(locale, 'orders')}>{copy.clear}</NavigationLink></p> : null}
    <button ref={trigger} type="button" className={'filter-trigger' + (active ? ' is-active' : '')} aria-haspopup="dialog" aria-expanded={open}
      aria-label={name} title={name} onClick={() => setOpen(true)}>
      <FilterIcon />{active ? <span className="filter-count" aria-hidden="true">{active}</span> : null}
    </button>
    {open ? <dialog ref={dialog} className="filter-drawer" aria-labelledby="order-filter-title" onCancel={(event) => { event.preventDefault(); setOpen(false); }}
      onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <Form action={adminTabHref(locale, 'products')} className="filter-drawer-form" onSubmit={() => setOpen(false)}>
        {/* The filters belong to the Orders tab of the dashboard. */}
        <input type="hidden" name="tab" value="orders" />
        <header className="filter-drawer-head"><h2 id="order-filter-title"><FilterIcon />{copy.title}</h2>
          <button type="button" className="filter-drawer-close" aria-label={copy.close} onClick={() => setOpen(false)}><span aria-hidden="true">×</span></button></header>
        <div className="filter-drawer-body">
          <fieldset className="filter-field filter-statuses" aria-describedby="order-filter-status-help"><legend>{copy.status}</legend>
            <p className="order-help" id="order-filter-status-help">{copy.statusHelp}</p>
            <div className="filter-status-options">{orderFilterStatuses.map((status) => <label className={'filter-status order-status-' + status} key={status}>
              <input type="checkbox" name="status" value={status} defaultChecked={values.status.includes(status)} />
              <span className="filter-status-check" aria-hidden="true" />{labels[status]}</label>)}</div>
          </fieldset>
          <div className="filter-field"><label htmlFor="order-filter-from">{copy.from}</label><input id="order-filter-from" name="from" type="date" defaultValue={values.from} /></div>
          <div className="filter-field"><label htmlFor="order-filter-to">{copy.to}</label><input id="order-filter-to" name="to" type="date" defaultValue={values.to} /></div>
          <p className="order-help">{copy.timezone}</p>
        </div>
        <footer className="filter-drawer-foot">
          <NavigationLink className="btn btn-ghost" href={adminTabHref(locale, 'orders')} onClick={() => setOpen(false)}>{copy.clear}</NavigationLink>
          <button className="btn btn-primary" type="submit">{copy.apply}</button>
        </footer>
      </Form>
    </dialog> : null}
  </div>;
}
