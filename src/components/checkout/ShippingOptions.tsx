'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { quoteShipping } from '@/lib/shipping/actions';
import { shippingAddressSchema, type ShippingChoice, type ShippingQuoteResult } from '@/lib/shipping/schema';
import type { CartLine } from '@/lib/cart/state';
import { formatPrice } from '@/lib/products/format';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';

type Props = {
  locale: Locale; copy: Dictionary['store']['checkout']['carrier']; lines: CartLine[];
  cartKey: string; disabled: boolean; choice: ShippingChoice | null;
  onChange: (choice: ShippingChoice | null) => void;
};
const provinces = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'] as const;

export function ShippingOptions({ locale, copy, lines, cartKey, disabled, choice, onChange }: Props) {
  const [address, setAddress] = useState({ name: '', line1: '', line2: '', city: '', province: 'BC', postalCode: '' });
  const [quote, setQuote] = useState<{ key: string; result: ShippingQuoteResult } | null>(null);
  const [invalidAddress, setInvalidAddress] = useState(false);
  const [pending, startTransition] = useTransition();
  const quoteKey = cartKey + ':' + JSON.stringify(address);
  const current = quote?.key === quoteKey ? quote.result : null;

  function update(field: keyof typeof address, value: string) {
    setAddress((previous) => ({ ...previous, [field]: value }));
    setInvalidAddress(false);
    onChange(null);
  }
  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || disabled) return;
    const parsed = shippingAddressSchema.safeParse(address);
    if (!parsed.success) { setInvalidAddress(true); onChange(null); return; }
    setInvalidAddress(false);
    onChange(null);
    startTransition(async () => {
      try { setQuote({ key: quoteKey, result: await quoteShipping({ locale, lines, postalCode: parsed.data.postalCode }) }); }
      catch { setQuote({ key: quoteKey, result: { ok: false, error: 'providerUnavailable' } }); }
    });
  }

  return <section className="checkout-shipping" aria-labelledby="shipping-title" aria-busy={pending}>
    <h2 id="shipping-title">{copy.title}</h2>
    <p>{copy.note}</p>
    <form method="post" onSubmit={calculate}>
      <fieldset disabled={disabled || pending}>
        {(['name', 'line1', 'line2', 'city'] as const).map((field) => <label key={field} htmlFor={'shipping-' + field}>
          {copy[field]}<input id={'shipping-' + field} name={field} value={address[field]} required={field !== 'line2'}
            maxLength={field === 'name' || field === 'city' ? 100 : 150} minLength={field === 'line1' ? 3 : field === 'line2' ? 0 : 2}
            autoComplete={{ name: 'shipping name', line1: 'shipping address-line1', line2: 'shipping address-line2', city: 'shipping address-level2' }[field]}
            onChange={(event) => update(field, event.target.value)} /></label>)}
        <div className="shipping-location"><label htmlFor="shipping-province">{copy.province}
          {/* The value sent stays the two-letter code; the list shows the name in the page language. */}
          <select className="site-select" id="shipping-province" name="province" autoComplete="shipping address-level1" value={address.province} onChange={(event) => update('province', event.target.value)}>
            {provinces.map((province) => <option key={province} value={province}>{copy.provinces[province]} ({province})</option>)}
          </select></label>
          <label htmlFor="shipping-postal-code">{copy.postalCode}<input id="shipping-postal-code" name="postalCode" autoComplete="shipping postal-code"
            value={address.postalCode} required maxLength={10} onChange={(event) => update('postalCode', event.target.value)} /></label>
        </div>
        <button className="btn btn-ghost" type="submit" aria-busy={pending || undefined}>{pending ? copy.calculating : copy.calculate}</button>
      </fieldset>
    </form>
    {invalidAddress ? <p role="alert">{copy.invalidAddress}</p> : null}
    {current && !current.ok ? <p role="alert">{copy.errors[current.error]}</p> : null}
    {current?.ok ? <fieldset className="shipping-rates" disabled={disabled || pending}>
      <legend>{copy.services}</legend>
      {current.rates.map((rate) => <label key={rate.serviceCode}>
        <input type="radio" name="shipping-service" value={rate.serviceCode} checked={choice?.serviceCode === rate.serviceCode}
          onChange={() => {
            const parsed = shippingAddressSchema.safeParse(address);
            if (parsed.success) onChange({ address: parsed.data, serviceCode: rate.serviceCode, amountCents: rate.amountCents });
          }} />
        <span>{rate.name}{rate.transitDays !== null ? <small>{(rate.transitDays === 1 ? copy.transitOne : copy.transit).replace('{days}', String(rate.transitDays))}</small> : null}</span>
        <strong>{formatPrice(rate.amountCents, locale)}</strong>
      </label>)}
    </fieldset> : null}
  </section>;
}
