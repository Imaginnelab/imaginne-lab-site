'use client';

import { useRef, useState, useTransition } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { CountryCode } from 'libphonenumber-js';
import { sendContactMessage } from '@/lib/contact/actions';
import { CountryPicker } from './CountryPicker';
import { AttachmentPicker, type Attachment } from './AttachmentPicker';
import { CONTACT_LIMITS, contactSchema, type ContactField } from '@/lib/contact/schema';
import { DEFAULT_PHONE_COUNTRY, SUGGESTED_PHONE_COUNTRIES, formatPhoneInput, phoneDigits, phoneForMessage,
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
  const [attachments, setAttachments] = useState<Attachment[]>([]);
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
    // Photos still being prepared would be left out without notice: wait for them.
    if (attachments.some((item) => item.status !== 'ready')) { setStatus({ kind: 'error', text: copy.attachments.preparing }); return; }
    setInvalid([]); setStatus(null);
    let files: FormData | undefined;
    if (attachments.length) {
      files = new FormData();
      for (const item of attachments) if (item.blob) files.append('files', item.blob, item.blob.type === 'image/webp' ? 'photo.webp' : 'photo.jpg');
    }
    start(async () => {
      const result = await sendContactMessage(input, files).catch(() => ({ ok: false as const, error: 'unavailable' as const }));
      if (result.ok) {
        setValues(empty); setCountry(DEFAULT_PHONE_COUNTRY); setAttachments([]); setStatus({ kind: 'success', text: copy.success });
        return;
      }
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
  function chooseCountry(code: CountryCode) {
    setCountry(code);
    setValues((current) => ({ ...current, phone: formatPhoneInput(current.phone, code) }));
    if (invalid.includes('phone')) setInvalid((current) => current.filter((item) => item !== 'phone'));
  }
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
            <CountryPicker countries={countries} suggested={SUGGESTED_PHONE_COUNTRIES} value={country} disabled={pending}
              onChange={chooseCountry} copy={{ label: copy.phoneCountry, suggested: copy.phoneSuggested, all: copy.phoneAll, search: copy.phoneSearch, empty: copy.phoneNoResults }} />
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
        <AttachmentPicker items={attachments} onChange={setAttachments} disabled={pending} copy={copy.attachments}>
          <textarea {...field('message')} rows={5} required placeholder={copy.messagePlaceholder} />
        </AttachmentPicker>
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
