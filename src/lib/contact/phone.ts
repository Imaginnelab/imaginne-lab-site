import { AsYouType, getCountries, getCountryCallingCode, getExampleNumber, isPossiblePhoneNumber, parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from 'libphonenumber-js';
import examples from 'libphonenumber-js/examples.mobile.json';

// The phone in the contact form: a country, then the number in that country's own format. The
// message stores it in international format (+1 604 555 0101). Only the length is checked
// (the "min" metadata): numbering plans change and a contact form should not turn away a
// real number that this copy of the rules does not know yet.

export type PhoneCountry = { code: CountryCode; name: string; dial: string };

// The store is in Canada; most messages come from these countries, so they are listed first.
export const DEFAULT_PHONE_COUNTRY: CountryCode = 'CA';
export const SUGGESTED_PHONE_COUNTRIES: readonly CountryCode[] = ['CA', 'US', 'BR', 'PT', 'FR'];
// E.164: at most 15 digits, calling code included.
const MAX_DIGITS = 15;

export function isPhoneCountry(value: string): value is CountryCode {
  return (getCountries() as string[]).includes(value);
}

// Every country with its name in the page language, sorted by name. Built on the server so the
// names never differ between the server's and the browser's copy of the language data.
export function phoneCountries(locale: string): PhoneCountry[] {
  const names = new Intl.DisplayNames([locale], { type: 'region', fallback: 'code' });
  const collator = new Intl.Collator(locale);
  return getCountries()
    .map((code) => ({ code, name: names.of(code) ?? code, dial: '+' + getCountryCallingCode(code) }))
    .sort((a, b) => collator.compare(a.name, b.name));
}

export function phoneDigits(value: string) {
  return value.replace(/\D/g, '').slice(0, MAX_DIGITS);
}

// What the field shows while someone types: the digits in the chosen country's format.
// The digits a number of this country can have: anything typed past its longest length is dropped.
export function phoneDigitsFor(value: string, country: CountryCode) {
  let digits = phoneDigits(value);
  while (digits.length > 1 && validatePhoneNumberLength(digits, country) === 'TOO_LONG') digits = digits.slice(0, -1);
  return digits;
}

export function formatPhoneInput(value: string, country: CountryCode) {
  const digits = phoneDigitsFor(value, country);
  if (!digits) return '';
  const typed = new AsYouType(country).input(digits);
  if (typed !== digits) return typed;
  // A complete number typed without its national prefix (612345678 in France) is shown the way
  // the country writes it (06 12 34 56 78).
  const number = parsePhoneNumberFromString(digits, country);
  return number?.isPossible() ? number.formatNational() : typed;
}

// A number written with its calling code (+55 11 …, pasted or filled in by the browser) moves
// to that country. Returns undefined when the text does not start with +.
export function phoneFromInternational(value: string, current: CountryCode): { country: CountryCode; national: string } | undefined {
  if (!value.trim().startsWith('+')) return undefined;
  const typed = new AsYouType();
  typed.input('+' + phoneDigits(value));
  const callingCode = typed.getCallingCode();
  if (!callingCode) return undefined;
  const country = callingCode === getCountryCallingCode(current) ? current
    : typed.getCountry() ?? getCountries().find((code) => getCountryCallingCode(code) === callingCode);
  if (!country) return undefined;
  const national = phoneDigits(value).slice(callingCode.length);
  return { country, national: formatPhoneInput(national, country) };
}

// What is sent: empty, or the international form of a number with a possible length for the
// country. Undefined means the number cannot be right.
export function phoneForMessage(national: string, country: CountryCode): string | undefined {
  const digits = phoneDigits(national);
  if (!digits) return '';
  const number = parsePhoneNumberFromString(digits, country);
  return number?.isPossible() ? number.formatInternational() : undefined;
}

// The checked value on both sides: empty, or a number with its calling code and a possible length.
export function isPhoneForMessage(value: string) {
  return value === '' || (value.startsWith('+') && isPossiblePhoneNumber(value));
}

export function phonePlaceholder(country: CountryCode) {
  return getExampleNumber(country, examples)?.formatNational() ?? '';
}
