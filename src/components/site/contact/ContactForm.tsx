'use client';

import { useRef, useState, useTransition } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { sendContactMessage } from '@/lib/contact/actions';
import { CONTACT_LIMITS, contactSchema, type ContactField } from '@/lib/contact/schema';

type Copy = Dictionary['home']['contact']['form'];
const fields: ContactField[] = ['name', 'phone', 'email', 'message'];
const empty = { name: '', phone: '', email: '', message: '' };

// Name, phone, email and comments. Checked in the browser for quick feedback and again on the
// server; the button shows a spinner while the message is on its way.
export function ContactForm({ locale, copy }: { locale: Locale; copy: Copy }) {
  const [values, setValues] = useState(empty);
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
    const input = { ...values, locale, website: honeypot.current?.value ?? '' };
    const checked = contactSchema.safeParse(input);
    if (!checked.success) {
      const list = [...new Set(checked.error.issues.map((issue) => String(issue.path[0])))].filter((field): field is ContactField => fields.includes(field as ContactField));
      setInvalid(list); setStatus({ kind: 'error', text: copy.errors.invalid }); focusFirst(list);
      return;
    }
    setInvalid([]); setStatus(null);
    start(async () => {
      const result = await sendContactMessage(input).catch(() => ({ ok: false as const, error: 'unavailable' as const }));
      if (result.ok) { setValues(empty); setStatus({ kind: 'success', text: copy.success }); return; }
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
          <input {...field('phone')} type="tel" autoComplete="tel" inputMode="tel" />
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
