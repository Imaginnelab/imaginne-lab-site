'use client';

import { useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { OrderDictionary } from '@/i18n/order-dictionaries';
import { fulfillmentStatuses, canTransition, type FulfillmentStatus, type OrderDetail } from '@/lib/orders/model';
import { updateOrderStatus } from '@/lib/orders/actions';

type Copy = OrderDictionary['admin'];
type Stage = Exclude<FulfillmentStatus, 'canceled'>;
const stages = fulfillmentStatuses.filter((value): value is Stage => value !== 'canceled');
const TRACKED: readonly FulfillmentStatus[] = ['shipped', 'delivered'];

// One line drawing per stage, in the site's stroke style.
const icons: Record<FulfillmentStatus, ReactNode> = {
  confirmed: <path d="M5 12.5l4.2 4.2L19 7" />,
  in_production: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></>,
  packing: <><path d="M3.5 7.5h17v4h-17z" /><path d="M5 11.5V20h14v-8.5M12 7.5V20M9.5 7.5C8 7.5 6.5 6.6 6.5 5.2S8.2 3 9.6 4.1L12 7.5l2.4-3.4c1.4-1.1 3.1-.3 3.1 1.1s-1.5 2.3-3 2.3" /></>,
  shipped: <><path d="M2.5 6.5h11v9.5h-11zM13.5 10h4l3 3.2V16h-7" /><circle cx="6.5" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>,
  delivered: <><path d="M4 11l8-6.5 8 6.5V20H4z" /><path d="M9 14.5l2.2 2.2L15.5 12" /></>,
  canceled: <path d="M7 7l10 10M17 7L7 17" />,
};
const Icon = ({ name }: { name: FulfillmentStatus }) => <svg className="order-stage-icon" viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>;

// The admin moves an order along its stages: a track of steps to click (done steps stay locked,
// as the server and the database refuse to go back), cancelation set apart, then the Canada
// Post tracking number, which opens only from "Shipped" on, and the delivery estimate.
export function OrderStatusEditor({ order, copy, labels }: { order: Pick<OrderDetail, 'id' | 'status' | 'revision' | 'trackingNumber' | 'estimatedDelivery'>; copy: Copy; labels: OrderDictionary['status'] }) {
  const router = useRouter();
  const saved = order.status === 'payment_pending' ? 'confirmed' : order.status;
  const [status, setStatus] = useState<FulfillmentStatus>(saved);
  const [trackingNumber, setTrackingNumber] = useState(order.trackingNumber);
  const [estimatedDelivery, setEstimatedDelivery] = useState(order.estimatedDelivery ?? '');
  const [message, setMessage] = useState<{ kind: 'saved' | 'error'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [reloading, startReload] = useTransition();
  const tracking = useRef<HTMLInputElement>(null);
  if (order.status === 'payment_pending') return null;

  const finished = saved === 'delivered' || saved === 'canceled';
  const tracked = TRACKED.includes(status);
  const canceling = status === 'canceled';
  const savedIndex = stages.indexOf(saved as Stage);
  const chosenIndex = canceling ? -1 : stages.indexOf(status as Stage);
  const dirty = status !== saved || (tracked && trackingNumber !== order.trackingNumber) || (!canceling && estimatedDelivery !== (order.estimatedDelivery ?? ''));
  const busy = pending || reloading;

  function choose(next: FulfillmentStatus) {
    setStatus(next); setMessage(null);
    // Choosing "Shipped" with no number yet goes straight to the number.
    if (TRACKED.includes(next) && !trackingNumber) requestAnimationFrame(() => tracking.current?.focus());
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !dirty) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await updateOrderStatus({ id: order.id, revision: order.revision, status,
          trackingNumber: tracked ? trackingNumber : '', estimatedDelivery: canceling ? '' : estimatedDelivery });
        if (!result.ok) { setMessage({ kind: 'error', text: copy[result.error] }); return; }
        setMessage({ kind: 'saved', text: copy.saved }); router.refresh();
      } catch { setMessage({ kind: 'error', text: copy.unavailable }); }
    });
  }
  const stepState = (index: number) => canceling || saved === 'canceled' ? 'is-muted'
    : index < savedIndex || (index === savedIndex && finished) ? 'is-done'
    : index === savedIndex ? 'is-current'
    : index <= chosenIndex ? 'is-next' : 'is-upcoming';
  const stepNote = (index: number) => ({ 'is-done': copy.stepDone, 'is-current': copy.stepCurrent, 'is-next': index === chosenIndex ? copy.stepChosen : copy.stepPassed, 'is-upcoming': '', 'is-muted': '' })[stepState(index)];
  // How far the line between the steps is drawn: dark up to the saved stage, amber up to the chosen one.
  const progress = (index: number) => (Math.max(index, 0) / (stages.length - 1)) * 100;

  return <section className={'order-section order-editor' + (canceling ? ' is-canceling' : '')} aria-labelledby="order-editor-title" aria-busy={busy}>
    <div className="order-editor-head">
      <h2 id="order-editor-title">{copy.edit}</h2>
      <button className="order-reload is-icon" type="button" disabled={busy} aria-busy={reloading || undefined} aria-label={copy.refresh} title={copy.refresh}
        onClick={() => { setMessage(null); startReload(() => router.refresh()); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4.5v4h-4" /></svg>
      </button>
    </div>
    <form method="post" onSubmit={submit}>
      <fieldset className="order-stages" disabled={busy}>
        <legend>{copy.status}</legend>
        <div className="order-track" style={{ '--saved': progress(savedIndex) + '%', '--chosen': progress(Math.max(chosenIndex, savedIndex)) + '%' } as React.CSSProperties}>
          <ol>
            {stages.map((stage, index) => {
              const allowed = canTransition(saved, stage);
              return <li key={stage} className={'order-stage ' + stepState(index)}>
                <input type="radio" name="status" id={'order-stage-' + stage} value={stage} checked={status === stage} disabled={!allowed}
                  onChange={() => choose(stage)} aria-describedby={stepNote(index) ? 'order-stage-' + stage + '-note' : undefined} />
                <label htmlFor={'order-stage-' + stage}>
                  <span className="order-stage-dot"><Icon name={stage} /></span>
                  <span className="order-stage-name">{labels[stage]}</span>
                  {stepNote(index) ? <small id={'order-stage-' + stage + '-note'}>{stepNote(index)}</small> : null}
                </label>
              </li>;
            })}
          </ol>
        </div>
        {saved === 'canceled' ? null : <div className="order-cancel">
          <input type="radio" name="status" id="order-stage-canceled" value="canceled" checked={canceling} disabled={!canTransition(saved, 'canceled')} onChange={() => choose('canceled')} />
          <label htmlFor="order-stage-canceled"><Icon name="canceled" />{copy.cancel}</label>
          {canceling ? <button className="order-cancel-undo" type="button" onClick={() => choose(saved)}>{copy.cancelUndo}</button> : null}
        </div>}
      </fieldset>

      <p className={'order-editor-state' + (canceling || saved === 'canceled' ? ' is-warning' : '')} aria-live="polite">
        {saved === 'canceled' ? copy.finalCanceled : canceling ? copy.cancelWarning : finished ? copy.finalDelivered
          : status !== saved ? copy.willMove.replace('{from}', labels[saved]).replace('{to}', labels[status]) : copy.pickStage}
      </p>

      <fieldset className="order-details-fields" disabled={busy}>
        <legend className="visually-hidden">{copy.details}</legend>
        <div className={'order-field order-tracking' + (tracked ? ' is-open' : ' is-locked')}>
          <label htmlFor="order-tracking">{copy.tracking}</label>
          <div className="order-input">
            <svg viewBox="0 0 24 24" aria-hidden="true">{tracked ? <><path d="M2.5 6.5h11v9.5h-11zM13.5 10h4l3 3.2V16h-7" /><circle cx="6.5" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></> : <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>}</svg>
            <input id="order-tracking" ref={tracking} value={tracked ? trackingNumber : ''} maxLength={50} disabled={!tracked} autoComplete="off" spellCheck={false}
              placeholder={tracked ? '1234 5678 9012 3456' : ''} aria-describedby="order-tracking-help" onChange={(event) => { setTrackingNumber(event.target.value); setMessage(null); }} />
          </div>
          <p className="order-field-help" id="order-tracking-help">{tracked ? copy.trackingReady : copy.trackingLocked.replace('{stage}', labels.shipped)}</p>
        </div>
        <div className={'order-field' + (canceling ? ' is-locked' : '')}>
          <label htmlFor="order-estimate">{copy.estimate}</label>
          <div className="order-input">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
            <input id="order-estimate" type="date" value={canceling ? '' : estimatedDelivery} disabled={canceling} aria-describedby={canceling ? 'order-estimate-help' : undefined}
              onChange={(event) => { setEstimatedDelivery(event.target.value); setMessage(null); }} />
          </div>
          {canceling ? <p className="order-field-help" id="order-estimate-help">{copy.estimateLocked}</p> : null}
        </div>
      </fieldset>

      <div className="order-editor-foot">
        <p className="order-help">{copy.note}</p>
        <div className="order-editor-actions">
          <p className={'order-editor-message' + (message ? ' is-' + message.kind : dirty ? ' is-dirty' : '')} role="status">
            {message ? message.text : dirty ? copy.unsaved : ''}
          </p>
          <button className={'btn btn-primary' + (canceling ? ' is-danger' : '')} type="submit" disabled={busy || !dirty} aria-busy={pending || undefined}>
            {pending ? copy.saving : canceling ? copy.saveCancel : copy.save}
          </button>
        </div>
      </div>
    </form>
  </section>;
}
