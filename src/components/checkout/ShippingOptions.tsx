'use client';

import { useRef, useState, useTransition, type FormEvent } from 'react';
import { quoteShipping } from '@/lib/shipping/actions';
import { POSTAL_PREFIXES, PROVINCES, addressProblems, formatPostalCode, newShippingAddressSchema, type AddressField, type ShippingChoice, type ShippingQuoteResult } from '@/lib/shipping/schema';
import type { CartLine } from '@/lib/cart/state';
import { formatPrice } from '@/lib/products/format';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';

type Props = {
  locale: Locale; copy: Dictionary['store']['checkout']['carrier']; lines: CartLine[];
  cartKey: string; disabled: boolean; choice: ShippingChoice | null;
  onChange: (choice: ShippingChoice | null) => void;
};
const fieldOrder: AddressField[] = ['name', 'line1', 'line2', 'city', 'postalCode'];

export function ShippingOptions({ locale, copy, lines, cartKey, disabled, choice, onChange }: Props) {
  const [address, setAddress] = useState({ name: '', line1: '', line2: '', city: '', province: 'BC', postalCode: '' });
  const [quote, setQuote] = useState<{ key: string; result: ShippingQuoteResult } | null>(null);
  // Fields the person has left or tried to submit: only those show their message.
  const [touched, setTouched] = useState<Partial<Record<AddressField, boolean>>>({});
  const form = useRef<HTMLFormElement>(null);
  const problems = addressProblems(address);
  const shown = (field: AddressField) => (touched[field] ? problems[field] : undefined);
  const [pending, startTransition] = useTransition();
  const quoteKey = cartKey + ':' + JSON.stringify(address);
  const current = quote?.key === quoteKey ? quote.result : null;

  function update(field: keyof typeof address, value: string) {
    setAddress((previous) => ({ ...previous, [field]: field === 'postalCode' ? formatPostalCode(value) : value }));
    // Changing the province re-checks the postal code against it.
    if (field === 'province' && address.postalCode) setTouched((previous) => ({ ...previous, postalCode: true }));
    onChange(null);
  }
  const leave = (field: AddressField) => () => { if (address[field] || field === 'postalCode') setTouched((previous) => ({ ...previous, [field]: true })); };
  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || disabled) return;
    const parsed = newShippingAddressSchema.safeParse(address);
    if (!parsed.success) {
      setTouched({ name: true, line1: true, line2: true, city: true, postalCode: true });
      onChange(null);
      const first = fieldOrder.find((field) => problems[field]);
      if (first) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('#shipping-' + (first === 'postalCode' ? 'postal-code' : first))?.focus());
      return;
    }
    onChange(null);
    startTransition(async () => {
      try { setQuote({ key: quoteKey, result: await quoteShipping({ locale, lines, postalCode: parsed.data.postalCode }) }); }
      catch { setQuote({ key: quoteKey, result: { ok: false, error: 'providerUnavailable' } }); }
    });
  }

  return <section className="checkout-shipping" aria-labelledby="shipping-title" aria-busy={pending}>
    <h2 id="shipping-title">{copy.title}</h2>
    <p>{copy.note}</p>
    <form method="post" onSubmit={calculate} noValidate ref={form}>
      <fieldset disabled={disabled || pending}>
        {(['name', 'line1', 'line2', 'city'] as const).map((field) => <div key={field} className="shipping-field">
          <label htmlFor={'shipping-' + field}>{copy[field]}</label>
          <input id={'shipping-' + field} name={field} value={address[field]} required={field !== 'line2'}
            maxLength={field === 'name' || field === 'city' ? 100 : 150}
            placeholder={field === 'line1' ? copy.line1Placeholder : undefined}
            autoComplete={{ name: 'shipping name', line1: 'shipping address-line1', line2: 'shipping address-line2', city: 'shipping address-level2' }[field]}
            aria-invalid={shown(field) ? true : undefined} aria-describedby={shown(field) ? 'shipping-' + field + '-error' : undefined}
            onBlur={leave(field)} onChange={(event) => update(field, event.target.value)} />
          {shown(field) ? <p className="shipping-field-error" id={'shipping-' + field + '-error'}>{copy.fieldErrors[field]}</p> : null}
        </div>)}
        <div className="shipping-location">
          <div className="shipping-field"><label htmlFor="shipping-province">{copy.province}</label>
            {/* The value sent stays the two-letter code; the list shows the name in the page language. */}
            <select className="site-select" id="shipping-province" name="province" autoComplete="shipping address-level1" value={address.province} onChange={(event) => update('province', event.target.value)}>
              {PROVINCES.map((province) => <option key={province} value={province}>{copy.provinces[province]} ({province})</option>)}
            </select></div>
          <div className="shipping-field"><label htmlFor="shipping-postal-code">{copy.postalCode}</label>
            <input id="shipping-postal-code" name="postalCode" autoComplete="shipping postal-code" inputMode="text" autoCapitalize="characters" spellCheck={false}
              placeholder={POSTAL_PREFIXES[address.province as keyof typeof POSTAL_PREFIXES][0] + '1A 1A1'}
              value={address.postalCode} required maxLength={7} onBlur={leave('postalCode')} onChange={(event) => update('postalCode', event.target.value)}
              aria-invalid={shown('postalCode') ? true : undefined} aria-describedby={shown('postalCode') ? 'shipping-postal-code-error' : undefined} />
            {shown('postalCode') ? <p className="shipping-field-error" id="shipping-postal-code-error">{shown('postalCode') === 'postalProvince'
              ? copy.fieldErrors.postalProvince.replace('{province}', copy.provinces[address.province as keyof typeof copy.provinces])
                .replace('{letters}', POSTAL_PREFIXES[address.province as keyof typeof POSTAL_PREFIXES].split('').join(', '))
              : copy.fieldErrors.postalFormat}</p> : null}
          </div>
        </div>
        <div className="shipping-actions">
          <button className="btn btn-primary" type="submit" aria-busy={pending || undefined}>{pending ? copy.calculating : copy.calculate}</button>
        </div>
      </fieldset>
    </form>
    {current && !current.ok ? <p className="shipping-alert" role="alert">{copy.errors[current.error]}</p> : null}
    {current?.ok ? <fieldset className="shipping-rates" disabled={disabled || pending}>
      <legend>{copy.services}</legend>
      {current.rates.map((rate) => <label key={rate.serviceCode}>
        <input type="radio" name="shipping-service" value={rate.serviceCode} checked={choice?.serviceCode === rate.serviceCode}
          onChange={() => {
            const parsed = newShippingAddressSchema.safeParse(address);
            if (parsed.success) onChange({ address: parsed.data, serviceCode: rate.serviceCode, amountCents: rate.amountCents });
          }} />
        <span>{rate.name}{rate.transitDays !== null ? <small>{(rate.transitDays === 1 ? copy.transitOne : copy.transit).replace('{days}', String(rate.transitDays))}</small> : null}</span>
        <strong>{formatPrice(rate.amountCents, locale)}</strong>
      </label>)}
    </fieldset> : null}
  </section>;
}
