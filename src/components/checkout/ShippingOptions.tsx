'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { cityOfPostalCode, loadPostalPlaces, provinceOfPostalCode, type PostalPlaces } from '@/lib/shipping/postal-places';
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
// The postal code comes first: it fills in the province and, when known, the city.
const fieldOrder: AddressField[] = ['name', 'postalCode', 'city', 'line1', 'line2'];

export function ShippingOptions({ locale, copy, lines, cartKey, disabled, choice, onChange }: Props) {
  const [address, setAddress] = useState({ name: '', line1: '', line2: '', city: '', province: 'BC', postalCode: '' });
  // The city filled in from the postal code, until the person types their own.
  const [filledCity, setFilledCity] = useState('');
  const [places, setPlaces] = useState<PostalPlaces | null>(null);
  const loading = useRef(false);
  // What the form holds now, for the list that arrives later.
  const latest = useRef({ address, filledCity });
  useEffect(() => { latest.current = { address, filledCity }; });
  const [quote, setQuote] = useState<{ key: string; result: ShippingQuoteResult } | null>(null);
  // Fields the person has left or tried to submit: only those show their message.
  const [touched, setTouched] = useState<Partial<Record<AddressField, boolean>>>({});
  const form = useRef<HTMLFormElement>(null);
  const problems = addressProblems(address);
  const shown = (field: AddressField) => (touched[field] ? problems[field] : undefined);
  const [pending, startTransition] = useTransition();
  const quoteKey = cartKey + ':' + JSON.stringify(address);
  const current = quote?.key === quoteKey ? quote.result : null;

  // A postal code sets its province and, if the city is empty or was filled in by an earlier
  // code, its city; a code with no known city clears a city it had filled in.
  function located(previous: typeof address, postalCode: string, data: PostalPlaces | null, filled: string) {
    const next = { ...previous, postalCode };
    const province = provinceOfPostalCode(postalCode, previous.province);
    if (province) next.province = province;
    const place = cityOfPostalCode(data, postalCode);
    const mine = !previous.city || previous.city === filled;
    if (place && mine) { next.province = place.province; next.city = place.city; }
    else if (!place && filled && previous.city === filled && postalCode.replace(/\s/g, '').length >= 3) next.city = '';
    return { next, filled: place && mine ? place.city : next.city === previous.city ? filled : '' };
  }
  function load() {
    if (loading.current) return;
    loading.current = true;
    loadPostalPlaces().then((data) => {
      setPlaces(data);
      // A code typed before the list arrived gets its city now.
      const result = located(latest.current.address, latest.current.address.postalCode, data, latest.current.filledCity);
      setAddress(result.next); setFilledCity(result.filled);
    }).catch(() => { loading.current = false; });
  }
  function update(field: keyof typeof address, value: string) {
    if (field === 'postalCode') {
      const result = located(address, formatPostalCode(value), places, filledCity);
      setAddress(result.next); setFilledCity(result.filled);
      if (result.next.postalCode !== address.postalCode && result.next.province !== address.province && address.postalCode) setTouched((previous) => ({ ...previous, postalCode: true }));
      onChange(null);
      return;
    }
    setAddress((previous) => ({ ...previous, [field]: value }));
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

  const cities = places?.cities[address.province as keyof PostalPlaces['cities']] ?? [];
  const text = (field: 'name' | 'line1' | 'line2' | 'city') => {
    const city = field === 'city', filled = city && !!filledCity && address.city === filledCity;
    const described = [shown(field) ? 'shipping-' + field + '-error' : '', filled ? 'shipping-city-filled' : ''].filter(Boolean).join(' ');
    return <div className="shipping-field">
      <label htmlFor={'shipping-' + field}>{copy[field]}</label>
      <input id={'shipping-' + field} name={field} value={address[field]} required={field !== 'line2'}
        maxLength={field === 'name' || city ? 100 : 150}
        placeholder={field === 'line1' ? copy.line1Placeholder : undefined}
        autoComplete={{ name: 'shipping name', line1: 'shipping address-line1', line2: 'shipping address-line2', city: 'shipping address-level2' }[field]}
        list={city && cities.length ? 'shipping-city-list' : undefined} className={filled ? 'is-filled' : undefined}
        aria-invalid={shown(field) ? true : undefined} aria-describedby={described || undefined}
        onFocus={city ? load : undefined} onBlur={leave(field)} onChange={(event) => update(field, event.target.value)} />
      {shown(field) ? <p className="shipping-field-error" id={'shipping-' + field + '-error'}>{copy.fieldErrors[field]}</p> : null}
      {city ? <>
        {/* The towns of the chosen province, as suggestions; any other name can still be typed. */}
        {cities.length ? <datalist id="shipping-city-list">{cities.map((name) => <option key={name} value={name} />)}</datalist> : null}
        {filled ? <p className="shipping-field-help is-filled" id="shipping-city-filled">{copy.cityFilled}</p> : null}
        <p className="shipping-field-source">{copy.citySource} <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (CC BY 4.0)</p>
      </> : null}
    </div>;
  };

  return <section className="checkout-shipping" aria-labelledby="shipping-title" aria-busy={pending}>
    <h2 id="shipping-title">{copy.title}</h2>
    <p>{copy.note}</p>
    <form method="post" onSubmit={calculate} noValidate ref={form}>
      <fieldset disabled={disabled || pending}>
        {text('name')}
        <div className="shipping-location">
          <div className="shipping-field"><label htmlFor="shipping-postal-code">{copy.postalCode}</label>
            <input id="shipping-postal-code" name="postalCode" autoComplete="shipping postal-code" inputMode="text" autoCapitalize="characters" spellCheck={false}
              placeholder={POSTAL_PREFIXES[address.province as keyof typeof POSTAL_PREFIXES][0] + '1A 1A1'}
              value={address.postalCode} required maxLength={7} onFocus={load} onBlur={leave('postalCode')} onChange={(event) => { load(); update('postalCode', event.target.value); }}
              aria-invalid={shown('postalCode') ? true : undefined} aria-describedby={'shipping-postal-help' + (shown('postalCode') ? ' shipping-postal-code-error' : '')} />
            <p className="shipping-field-help" id="shipping-postal-help">{copy.postalHelp}</p>
            {shown('postalCode') ? <p className="shipping-field-error" id="shipping-postal-code-error">{shown('postalCode') === 'postalProvince'
              ? copy.fieldErrors.postalProvince.replace('{province}', copy.provinces[address.province as keyof typeof copy.provinces])
                .replace('{letters}', POSTAL_PREFIXES[address.province as keyof typeof POSTAL_PREFIXES].split('').join(', '))
              : copy.fieldErrors.postalFormat}</p> : null}
          </div>
          <div className="shipping-field"><label htmlFor="shipping-province">{copy.province}</label>
            {/* The value sent stays the two-letter code; the list shows the name in the page language. */}
            <select className="site-select" id="shipping-province" name="province" autoComplete="shipping address-level1" value={address.province} onChange={(event) => update('province', event.target.value)}>
              {PROVINCES.map((province) => <option key={province} value={province}>{copy.provinces[province]} ({province})</option>)}
            </select></div>
        </div>
        {text('city')}
        {text('line1')}
        {text('line2')}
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
