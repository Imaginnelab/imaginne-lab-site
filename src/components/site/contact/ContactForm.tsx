'use client';

import { useRef, useState, useTransition } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { sendContactMessage } from '@/lib/contact/actions';
import { CONTACT_LIMITS, contactSchema, type ContactField } from '@/lib/contact/schema';
import { DEFAULT_PHONE_COUNTRY, SUGGESTED_PHONE_COUNTRIES, formatPhoneInput, isPhoneCountry, phoneDigits, phoneForMessage,
  phoneFromInternational, phonePlaceholder, type PhoneCountry } from '@/lib/contact/phone';

type Copy = Dictionary['home']['contact']['form'];
const fields: ContactField[] = ['name', 'phone', 'email', 'message'];
const empty = { name: '', phone: '', email: '', message: '' };

// Name, phone, email and comments. Checked in the browser for quick feedback and again on the
// server; the button shows a spinner while the message is on its way. The phone has a country
// list and takes that country's format while it is typed; it is sent in international form.
export function ContactForm({ locale, copy, countries }: { locale: Locale; copy: Copy; countries: PhoneCountry[] }) {
  const [values, setValues] = useState(empty);
  const [country, setCountry] = useState(DEFAULT_PHONE_COUNTRY);
  const [invalid, setInvalid] = useState<ContactField[]>([]);
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const honeypot = useRef<HTMLInputElement>(null);

  function focusFirst(list: ContactField[]) {
    const first = fields.find((field) => list.includes(field));
    if (first) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus());
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const phone = phoneForMessage(values.phone, country);
    const input = { ...values, phone: phone ?? values.phone, locale, website: honeypot.current?.value ?? '' };
    const checked = contactSchema.safeParse(input);
    if (!checked.success || phone === undefined) {
      const issues = checked.success ? [] : checked.error.issues.map((issue) => String(issue.path[0]));
      const list = [...new Set([...issues, ...(phone === undefined ? ['phone'] : [])])].filter((field): field is ContactField => fields.includes(field as ContactField));
      setInvalid(list); setStatus({ kind: 'error', text: copy.errors.invalid }); focusFirst(list);
      return;
    }
    setInvalid([]); setStatus(null);
    start(async () => {
      const result = await sendContactMessage(input).catch(() => ({ ok: false as const, error: 'unavailable' as const }));
      if (result.ok) { setValues(empty); setCountry(DEFAULT_PHONE_COUNTRY); setStatus({ kind: 'success', text: copy.success }); return; }
      if (result.error === 'invalid') { setInvalid(result.fields); focusFirst(result.fields); }
      setStatus({ kind: 'error', text: copy.errors[result.error] });
    });
  }
  const field = (name: ContactField) => ({
    id: 'contact-' + name, name, value: values[name], disabled: pending, maxLength: CONTACT_LIMITS[name],
    'aria-invalid': invalid.includes(name) || undefined,
    'aria-describedby': invalid.includes(name) ? 'contact-' + name + '-error' : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = event.target.value;
      setValues((current) => ({ ...current, [name]: value }));
      if (invalid.includes(name)) setInvalid((current) => current.filter((item) => item !== name));
    },
  });
  // Keeps the digits in the country's format while typing at the end; anywhere else the text is
  // left as typed so the caret does not jump. Deleting a space or a bracket deletes the digit
  // before it, and a number that starts with + moves the list to its country.
  function typePhone(event: React.ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    const international = phoneFromInternational(raw, country);
    let next: string;
    if (international) { setCountry(international.country); next = international.national; }
    else {
      let digits = phoneDigits(raw);
      const atEnd = event.target.selectionStart === null || event.target.selectionStart >= raw.length;
      if (atEnd && digits === phoneDigits(values.phone) && raw.length < values.phone.length) digits = digits.slice(0, -1);
      next = atEnd ? formatPhoneInput(digits, country) : raw.replace(/[^0-9()\-.\s]/g, '');
    }
    setValues((current) => ({ ...current, phone: next }));
    if (invalid.includes('phone')) setInvalid((current) => current.filter((item) => item !== 'phone'));
  }
  function chooseCountry(event: React.ChangeEvent<HTMLSelectElement>) {
    const code = event.target.value;
    if (!isPhoneCountry(code)) return;
    setCountry(code);
    setValues((current) => ({ ...current, phone: formatPhoneInput(current.phone, code) }));
    if (invalid.includes('phone')) setInvalid((current) => current.filter((item) => item !== 'phone'));
  }
  const chosen = countries.find((item) => item.code === country);
  const suggested = SUGGESTED_PHONE_COUNTRIES.map((code) => countries.find((item) => item.code === code)).filter((item): item is PhoneCountry => !!item);
  const option = (item: PhoneCountry) => <option key={item.code} value={item.code}>{item.name} ({item.dial})</option>;
  const error = (name: ContactField) => invalid.includes(name)
    ? <p className="contact-field-error" id={'contact-' + name + '-error'}>{copy.fieldErrors[name]}</p> : null;
  return (
    <form ref={form} method="post" className="contact-form" noValidate onSubmit={submit} aria-labelledby="contact-form-title">
      <h3 id="contact-form-title" className="contact-form-title">{copy.title}</h3>
      <div className="contact-form-row">
        <div className="contact-field">
          <label htmlFor="contact-name">{copy.name} <span className="contact-required" aria-hidden="true">*</span></label>
          <input {...field('name')} type="text" autoComplete="name" required />
          {error('name')}
        </div>
        <div className="contact-field">
          <label htmlFor="contact-phone">{copy.phone} <span className="contact-optional">{copy.optional}</span></label>
          <div className="contact-phone">
            <div className="contact-phone-country">
              {/* eslint-disable-next-line @next/next/no-img-element -- a 1 kB static SVG; the image optimizer adds nothing here. */}
              <img className="contact-phone-flag" src={'/flags/' + country + '.svg'} alt="" width={21} height={14} decoding="async" />
              <span aria-hidden="true">{chosen?.dial}</span>
              <svg className="icon" viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="M213.66,101.66l-80,80a8,8,0,0,1-11.32,0l-80-80A8,8,0,0,1,53.66,90.34L128,164.69l74.34-74.35a8,8,0,0,1,11.32,11.32Z" /></svg>
              <select id="contact-phone-country" name="phoneCountry" value={country} onChange={chooseCountry} disabled={pending}
                aria-label={copy.phoneCountry + (chosen ? ': ' + chosen.name + ' (' + chosen.dial + ')' : '')}>
                <optgroup label={copy.phoneSuggested}>{suggested.map(option)}</optgroup>
                <optgroup label={copy.phoneAll}>{countries.map(option)}</optgroup>
              </select>
            </div>
            <input {...field('phone')} onChange={typePhone} type="tel" autoComplete="tel-national" inputMode="tel" placeholder={phonePlaceholder(country)} />
          </div>
          {error('phone')}
        </div>
      </div>
      <div className="contact-field">
        <label htmlFor="contact-email">{copy.email} <span className="contact-required" aria-hidden="true">*</span></label>
        <input {...field('email')} type="email" autoComplete="email" required spellCheck={false} />
        {error('email')}
      </div>
      <div className="contact-field">
        <label htmlFor="contact-message">{copy.message} <span className="contact-required" aria-hidden="true">*</span></label>
        <textarea {...field('message')} rows={5} required placeholder={copy.messagePlaceholder} />
        {error('message')}
      </div>
      {/* Not for people: hidden from sight, from assistive technology and from the tab order. */}
      <div className="contact-trap" aria-hidden="true">
        <label htmlFor="contact-website">Website</label>
        <input ref={honeypot} id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <div className="contact-form-foot">
        <p className="contact-required-note"><span aria-hidden="true">*</span> {copy.required}</p>
        <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending || undefined}>
          {pending ? copy.sending : copy.send}
        </button>
      </div>
      <p className={'contact-status' + (status ? ' is-' + status.kind : '')} role={status?.kind === 'error' ? 'alert' : 'status'} aria-live="polite">
        {status?.text}
      </p>
    </form>
  );
}
