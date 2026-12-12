export const locales = ['en', 'pt', 'fr'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

export const isLocale = (value: string): value is Locale => (locales as readonly string[]).includes(value);

// Value for <html lang> and for Intl formatters.
export const htmlLang: Record<Locale, string> = { en: 'en', pt: 'pt-BR', fr: 'fr' };

// Number, date and currency formatting per language. The store is in Canada.
export const intlLocale: Record<Locale, string> = { en: 'en-CA', pt: 'pt-BR', fr: 'fr-CA' };

// Spanish was retired on 2026-12-12. Its old addresses (/es/...) are redirected by the proxy.
export const retiredLocales = ['es'] as const;

// Public path of a page in a locale. English lives at the root (/, /products/); Portuguese
// and French keep their prefix (/pt/, /fr/products/). `path` starts with "/".
export function localePath(locale: Locale, path = '/'): string {
  const clean = path === '/' ? '' : path.replace(/\/+$/, '');
  return `${locale === defaultLocale ? '' : `/${locale}`}${clean}/`;
}
