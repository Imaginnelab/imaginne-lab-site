'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { cityOfPostalCode, loadPostalPlaces, provinceOfPostalCode, type PostalPlaces } from '@/lib/shipping/postal-places';
import { quoteShipping } from '@/lib/shipping/actions';
import { deleteAddress, saveAddress } from '@/lib/addresses/actions';
import { MAX_SAVED_ADDRESSES, type SavedAddress, type SavedAddressError } from '@/lib/addresses/schema';
import { POSTAL_PREFIXES, PROVINCES, addressProblems, formatPostalCode, newShippingAddressSchema, type AddressField, type ShippingChoice, type ShippingQuoteResult } from '@/lib/shipping/schema';
import type { CartLine } from '@/lib/cart/state';
import { formatPrice } from '@/lib/products/format';
import { CityCombobox } from './CityCombobox';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';

type Props = {
  locale: Locale; copy: Dictionary['store']['checkout']['carrier']; lines: CartLine[];
  cartKey: string; disabled: boolean; choice: ShippingChoice | null;
  onChange: (choice: ShippingChoice | null) => void;
  savedAddresses: SavedAddress[]; signedIn: boolean;
};
type FormAddress = { name: string; line1: string; line2: string; city: string; province: string; postalCode: string };
const blank: FormAddress = { name: '', line1: '', line2: '', city: '', province: 'BC', postalCode: '' };
const formOf = (saved: SavedAddress): FormAddress => ({ name: saved.name, line1: saved.line1, line2: saved.line2, city: saved.city,
  province: saved.province, postalCode: formatPostalCode(saved.postalCode) });
// The postal code comes first: it fills in the province and, when known, the city.
const fieldOrder: AddressField[] = ['name', 'postalCode', 'city', 'line1', 'line2'];

export function ShippingOptions({ locale, copy, lines, cartKey, disabled, choice, onChange, savedAddresses, signedIn }: Props) {
  // Saved addresses show as cards; the form opens to add one, to change one, or when there are none.
  const [saved, setSaved] = useState(savedAddresses);
  const [selectedId, setSelectedId] = useState<string | null>(savedAddresses[0]?.id ?? null);
  const [mode, setMode] = useState<'list' | 'form'>(savedAddresses.length ? 'list' : 'form');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<SavedAddressError | null>(null);
  const [notice, setNotice] = useState(false);
  const [draft, setDraft] = useState<FormAddress>(blank);
  const selected = saved.find((item) => item.id === selectedId) ?? null;
  const address: FormAddress = mode === 'list' && selected ? formOf(selected) : draft;
  const setAddress = setDraft;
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
    setSaveError(null); setNotice(false);
    const keep = !!editingId || (signedIn && remember && saved.length < MAX_SAVED_ADDRESSES);
    startTransition(async () => {
      let key = quoteKey;
      if (keep) {
        const result = await saveAddress({ ...(editingId ? { id: editingId } : {}), address: parsed.data }).catch(() => null);
        if (result?.ok) {
          // The address now shows as a selected card; the quote below is for it.
          setSaved(result.addresses.some((item) => item.id === result.address.id) ? result.addresses : [result.address, ...result.addresses]);
          setSelectedId(result.address.id); setMode('list'); setEditingId(null); setNotice(true);
          key = cartKey + ':' + JSON.stringify(formOf(result.address));
        } else setSaveError(result ? result.error : 'unavailable');
      }
      await runQuote(key, parsed.data.postalCode);
    });
  }
  async function runQuote(key: string, postalCode: string) {
    try { setQuote({ key, result: await quoteShipping({ locale, lines, postalCode }) }); }
    catch { setQuote({ key, result: { ok: false, error: 'providerUnavailable' } }); }
  }
  // A saved card is quoted as soon as it is chosen, and again when the cart changes.
  const listQuote = mode === 'list' && selected && !disabled && !pending && !current ? quoteKey : null;
  useEffect(() => {
    if (!listQuote || !selected) return;
    startTransition(() => runQuote(listQuote, selected.postalCode));
    // runQuote reads only what listQuote already names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listQuote]);

  function choose(id: string) {
    if (id === selectedId) return;
    setSelectedId(id); setConfirmDelete(null); setNotice(false); onChange(null);
  }
  function openForm(item: SavedAddress | null) {
    setDraft(item ? formOf(item) : { ...blank, name: saved[0]?.name ?? '' });
    setFilledCity(''); setTouched({}); setEditingId(item?.id ?? null); setSaveError(null); setNotice(false);
    setConfirmDelete(null); setMode('form'); onChange(null);
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(item ? '#shipping-name' : '#shipping-postal-code')?.focus());
  }
  function closeForm() {
    setEditingId(null); setSaveError(null); setTouched({}); setMode('list'); onChange(null);
  }
  function remove(id: string) {
    setSaveError(null); setNotice(false);
    startTransition(async () => {
      const result = await deleteAddress(id).catch(() => null);
      if (!result?.ok) { setSaveError(result ? result.error : 'unavailable'); return; }
      setSaved(result.addresses); setConfirmDelete(null);
      if (id === selectedId) { setSelectedId(result.addresses[0]?.id ?? null); onChange(null); }
      if (!result.addresses.length) { setDraft(blank); setMode('form'); }
    });
  }

  const cities = places?.cities[address.province as keyof PostalPlaces['cities']] ?? [];
  const text = (field: 'name' | 'line1' | 'line2' | 'city') => {
    const city = field === 'city', filled = city && !!filledCity && address.city === filledCity;
    const described = [shown(field) ? 'shipping-' + field + '-error' : '', filled ? 'shipping-city-filled' : ''].filter(Boolean).join(' ');
    return <div className="shipping-field">
      <label htmlFor={'shipping-' + field}>{copy[field]}</label>
      {city ? <CityCombobox id="shipping-city" name="city" value={address.city} required maxLength={100} options={cities}
        toggleLabel={copy.cityToggle} listLabel={copy.cityList.replace('{province}', copy.provinces[address.province as keyof typeof copy.provinces])}
        className={filled ? 'is-filled' : undefined} aria-invalid={shown(field) ? true : undefined} aria-describedby={described || undefined}
        onFocus={load} onBlur={leave(field)} onValueChange={(value) => update('city', value)} />
      : <input id={'shipping-' + field} name={field} value={address[field]} required={field !== 'line2'}
        maxLength={field === 'name' ? 100 : 150}
        placeholder={field === 'line1' ? copy.line1Placeholder : undefined}
        autoComplete={{ name: 'shipping name', line1: 'shipping address-line1', line2: 'shipping address-line2' }[field as 'name' | 'line1' | 'line2']}
        aria-invalid={shown(field) ? true : undefined} aria-describedby={described || undefined}
        onBlur={leave(field)} onChange={(event) => update(field, event.target.value)} />}
      {shown(field) ? <p className="shipping-field-error" id={'shipping-' + field + '-error'}>{copy.fieldErrors[field]}</p> : null}
      {city ? <>
        {filled ? <p className="shipping-field-help is-filled" id="shipping-city-filled">{copy.cityFilled}</p> : null}
        <p className="shipping-field-source">{copy.citySource} <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (CC BY 4.0)</p>
      </> : null}
    </div>;
  };

  return <section className="checkout-shipping" aria-labelledby="shipping-title" aria-busy={pending}>
    <h2 id="shipping-title">{copy.title}</h2>
    <p>{copy.note}</p>
    {mode === 'list' && saved.length ? <div className="saved-addresses">
      <fieldset disabled={disabled || pending} aria-describedby={notice ? 'saved-address-notice' : undefined}>
        <legend>{copy.saved.title}</legend>
        <ul>{saved.map((item) => {
          const chosen = item.id === selectedId, asking = confirmDelete === item.id;
          return <li key={item.id} className={'saved-address' + (chosen ? ' is-selected' : '') + (asking ? ' is-confirming' : '')}>
            <label className="saved-address-main">
              <input type="radio" name="saved-address" value={item.id} checked={chosen} onChange={() => choose(item.id)} />
              <span className="saved-address-pin" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></svg></span>
              <span className="saved-address-text">
                <strong>{item.name}</strong>
                <span>{item.line1}{item.line2 ? ', ' + item.line2 : ''}</span>
                <span>{item.city}, {copy.provinces[item.province]} · {formatPostalCode(item.postalCode)}</span>
              </span>
            </label>
            {asking ? <div className="saved-address-confirm" role="group" aria-label={copy.saved.removeConfirm}>
              <span>{copy.saved.removeConfirm}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(null)}>{copy.saved.cancel}</button>
              <button type="button" className="btn btn-sm saved-address-danger" onClick={() => remove(item.id)}>{copy.saved.remove}</button>
            </div> : <div className="saved-address-tools">
              <button type="button" className="saved-address-icon" aria-label={copy.saved.edit.replace('{name}', item.name)} title={copy.saved.editTitle} onClick={() => openForm(item)}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></svg></button>
              <button type="button" className="saved-address-icon" aria-label={copy.saved.removeLabel.replace('{name}', item.name)} title={copy.saved.remove} onClick={() => setConfirmDelete(item.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></button>
            </div>}
          </li>;
        })}</ul>
        {notice ? <p className="saved-address-notice" id="saved-address-notice" role="status">{copy.saved.notice}</p> : null}
        <button type="button" className="saved-address-add" onClick={() => openForm(null)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" /></svg>{copy.saved.add}</button>
        {pending ? <p className="saved-address-status" role="status"><span className="saved-address-spinner" aria-hidden="true" />{copy.calculating}</p> : null}
      </fieldset>
    </div> : null}
    {mode === 'form' ? <form method="post" onSubmit={calculate} noValidate ref={form} className={saved.length ? 'shipping-form is-panel' : 'shipping-form'}>
      {saved.length ? <h3 className="shipping-form-title">{editingId ? copy.saved.editTitle : copy.saved.newTitle}</h3> : null}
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
        {signedIn && !editingId ? saved.length < MAX_SAVED_ADDRESSES
          ? <label className="shipping-remember"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            <span>{copy.saved.remember}</span></label>
          : <p className="shipping-field-help">{copy.saved.limit.replace('{max}', String(MAX_SAVED_ADDRESSES))}</p> : null}
        <div className="shipping-actions">
          {saved.length ? <button className="btn btn-ghost" type="button" onClick={closeForm}>{copy.saved.cancel}</button> : null}
          <button className="btn btn-primary" type="submit" aria-busy={pending || undefined}>{pending ? copy.calculating : editingId ? copy.saved.saveAndCalculate : copy.calculate}</button>
        </div>
      </fieldset>
    </form> : null}
    {saveError ? <p className="shipping-alert" role="alert">{copy.saved.errors[saveError]}</p> : null}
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
