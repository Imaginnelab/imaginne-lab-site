import { describe, expect, it } from 'vitest';
import { contactSchema } from './schema';
import { formatPhoneInput, isPhoneCountry, isPhoneForMessage, phoneCountries, phoneDigits, phoneForMessage, phoneFromInternational, phonePlaceholder } from './phone';

const message = { name: 'Ana', email: 'ana@example.com', message: 'Olá', locale: 'pt' as const, website: '' };

describe('phone field', () => {
  it('lists every country once, named in the page language, with its calling code', () => {
    for (const locale of ['pt', 'en', 'fr']) {
      const list = phoneCountries(locale);
      expect(list.length).toBeGreaterThan(200);
      expect(new Set(list.map((item) => item.code)).size).toBe(list.length);
      expect(list.every((item) => /^\+\d{1,3}$/.test(item.dial))).toBe(true);
    }
    expect(phoneCountries('pt').find((item) => item.code === 'BR')).toEqual({ code: 'BR', name: 'Brasil', dial: '+55' });
    expect(phoneCountries('fr').find((item) => item.code === 'CA')).toEqual({ code: 'CA', name: 'Canada', dial: '+1' });
    expect(phoneCountries('en').find((item) => item.code === 'DE')?.name).toBe('Germany');
  });

  it('formats the digits the way each country writes them', () => {
    expect(formatPhoneInput('6045550101', 'CA')).toBe('(604) 555-0101');
    expect(formatPhoneInput('11912345678', 'BR')).toBe('(11) 91234-5678');
    expect(formatPhoneInput('0612345678', 'FR')).toBe('06 12 34 56 78');
    expect(formatPhoneInput('612345678', 'FR')).toBe('06 12 34 56 78');
    expect(formatPhoneInput('912345678', 'PT')).toBe('912 345 678');
    // Letters and symbols never get in; at most 15 digits.
    expect(formatPhoneInput('60a4<script>', 'CA')).toBe('(604)');
    expect(phoneDigits('1'.repeat(30))).toHaveLength(15);
    expect(formatPhoneInput('', 'CA')).toBe('');
    // Typing past the country's longest number does nothing: the format stays.
    expect(formatPhoneInput('123123123123123', 'CA')).toBe('1 (231) 231-2312');
    expect(formatPhoneInput('60455501011234', 'CA')).toBe('(604) 555-0101');
    expect(formatPhoneInput('119123456789', 'BR')).toBe('(11) 91234-5678');
    expect(formatPhoneInput('061234567899', 'FR')).toBe('06 12 34 56 78');
  });

  it('sends the number in international form, and refuses a length the country does not use', () => {
    expect(phoneForMessage('(604) 555-0101', 'CA')).toBe('+1 604 555 0101');
    expect(phoneForMessage('(11) 91234-5678', 'BR')).toBe('+55 11 91234 5678');
    expect(phoneForMessage('06 12 34 56 78', 'FR')).toBe('+33 6 12 34 56 78');
    expect(phoneForMessage('', 'CA')).toBe('');
    expect(phoneForMessage('604 555', 'CA')).toBeUndefined();
    expect(phoneForMessage('11 91234-56789999', 'BR')).toBeUndefined();
  });

  it('moves to the country of a number written with its calling code', () => {
    expect(phoneFromInternational('+55 11 91234-5678', 'CA')).toEqual({ country: 'BR', national: '(11) 91234-5678' });
    expect(phoneFromInternational('+33612345678', 'CA')).toEqual({ country: 'FR', national: '06 12 34 56 78' });
    // +1 is shared: the chosen country stays when it already has that code.
    expect(phoneFromInternational('+1 604 555 0101', 'US')?.country).toBe('US');
    expect(phoneFromInternational('6045550101', 'CA')).toBeUndefined();
  });

  it('shows an example number for the chosen country', () => {
    expect(phonePlaceholder('CA')).toMatch(/^\(\d{3}\) \d{3}-\d{4}$/);
    expect(phonePlaceholder('BR')).toMatch(/^\(\d{2}\) \d{5}-\d{4}$/);
  });

  it('accepts only real country codes', () => {
    expect(isPhoneCountry('BR')).toBe(true);
    expect(isPhoneCountry('XX')).toBe(false);
    expect(isPhoneCountry('constructor')).toBe(false);
  });

  it('the server accepts an empty phone or an international number of possible length, nothing else', () => {
    expect(isPhoneForMessage('')).toBe(true);
    expect(contactSchema.safeParse({ ...message, phone: '+1 604 555 0101' }).success).toBe(true);
    expect(contactSchema.safeParse({ ...message, phone: '+55 11 91234 5678' }).success).toBe(true);
    expect(contactSchema.safeParse({ ...message, phone: '' }).success).toBe(true);
    for (const phone of ['6045550101', '+1 604 555', '+999 1234567', '+', '12345', '+1 604 555 0101 0101 0101'])
      expect(contactSchema.safeParse({ ...message, phone }).success, phone).toBe(false);
  });
});
