'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { previewCoupon } from '@/lib/checkout/actions';
import { COUPON_CODE, type CouponError } from '@/lib/checkout/schema';
import type { CartLine } from '@/lib/cart/state';
import { formatPrice } from '@/lib/products/format';
import { fill } from '@/lib/admin/client/text';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';

export type AppliedCoupon = { code: string; discountCents: number; subtotalCents: number };
type Copy = Dictionary['store']['checkout']['coupon'];

// One coupon per order. The code is checked on the server (which limits attempts); the page only
// shows the answer. When the cart changes, the discount is asked again for the new subtotal.
export function CouponField({ locale, copy, lines, subtotalCents, value, onChange, disabled }: {
  locale: Locale; copy: Copy; lines: CartLine[]; subtotalCents: number | null; value: AppliedCoupon | null;
  onChange: (coupon: AppliedCoupon | null) => void; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<CouponError | null>(null);
  const [notice, setNotice] = useState('');
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId(), errorId = useId();
  const stale = !!value && subtotalCents !== null && value.subtotalCents !== subtotalCents;
  const toggle = useRef<HTMLButtonElement>(null);
  // Changed their mind: the field closes empty and the focus goes back to "Have a coupon?".
  function cancel() {
    if (pending) return;
    setOpen(false); setCode(''); setError(null); setNotice('');
    requestAnimationFrame(() => toggle.current?.focus());
  }

  function check(wanted: string, total: number, quiet = false) {
    start(async () => {
      const result = await previewCoupon({ locale, lines, subtotalCents: total, code: wanted })
        .catch(() => ({ ok: false as const, error: 'unavailable' as const }));
      if (result.ok) {
        setError(null); setCode('');
        onChange({ code: result.code, discountCents: result.discountCents, subtotalCents: total });
        if (!quiet) setNotice(fill(copy.applied, { code: result.code, amount: formatPrice(result.discountCents, locale) }));
        return;
      }
      setError(result.error);
      if (quiet) { onChange(null); setOpen(true); setCode(wanted); }
      requestAnimationFrame(() => input.current?.focus());
    });
  }

  // The cart changed under an applied coupon: its discount is asked again (once per change).
  const asked = useRef('');
  useEffect(() => {
    if (!stale || !value || subtotalCents === null || pending || disabled) return;
    const key = value.code + ':' + subtotalCents;
    if (asked.current === key) return;
    const timer = setTimeout(() => { asked.current = key; check(value.code, subtotalCents, true); }, 600);
    return () => clearTimeout(timer);
  });

  if (value) return <div className="coupon-field">
    <div className={'coupon-applied' + (stale ? ' is-stale' : '')}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V6a1 1 0 011-1h16a1 1 0 011 1v3a3 3 0 000 6v3a1 1 0 01-1 1H4a1 1 0 01-1-1v-3a3 3 0 000-6z M9 5v14"
        fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeDasharray="0" /></svg>
      <span className="coupon-applied-code">{value.code}</span>
      <span className="coupon-applied-amount">{stale ? copy.updating : '−' + formatPrice(value.discountCents, locale)}</span>
      <button type="button" className="coupon-remove" disabled={disabled || pending} aria-label={fill(copy.remove, { code: value.code })}
        onClick={() => { onChange(null); setNotice(copy.removed); setError(null); setOpen(true); requestAnimationFrame(() => input.current?.focus()); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>
    </div>
    <p className="coupon-note">{copy.one}</p>
    <p className="visually-hidden" role="status">{notice}</p>
  </div>;

  return <div className="coupon-field">
    {!open ? <button ref={toggle} type="button" className="coupon-toggle" disabled={disabled} aria-expanded="false"
      onClick={() => { setOpen(true); requestAnimationFrame(() => input.current?.focus()); }}>{copy.toggle}</button> :
      <form className="coupon-form" noValidate onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); cancel(); } }} onSubmit={(event) => {
        event.preventDefault();
        const wanted = code.trim().toUpperCase();
        if (pending || disabled || subtotalCents === null) return;
        if (!COUPON_CODE.test(wanted)) { setError('invalid'); return; }
        setNotice(''); check(wanted, subtotalCents);
      }}>
        <div className="coupon-form-head"><label htmlFor={inputId}>{copy.label}</label>
          <button type="button" className="coupon-cancel" disabled={pending} onClick={cancel}>{copy.cancel}</button></div>
        <div className="coupon-entry">
          <input ref={input} id={inputId} name="coupon" value={code} maxLength={32} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            placeholder={copy.placeholder} disabled={disabled || pending} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
            onChange={(event) => { setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '')); setError(null); }} />
          {/* Same size while checking: the spinner takes the place of the word. */}
          <button type="submit" className="coupon-apply" disabled={disabled || pending || !code.trim() || subtotalCents === null} aria-busy={pending || undefined}>
            {pending ? <span className="visually-hidden">{copy.applying}</span> : copy.apply}
          </button>
        </div>
        {error ? <p className="coupon-error" id={errorId} role="alert">{copy.errors[error]}</p> : null}
        <p className="visually-hidden" role="status">{notice}</p>
      </form>}
  </div>;
}
