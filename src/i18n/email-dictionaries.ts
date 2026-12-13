import 'server-only';
import type { Locale } from './config';

// Texts of the order e-mails. The English file defines the shape and the other two must match it.
export type EmailDictionary = typeof import('../../messages/emails/en.json');
const dictionaries: Record<Locale, () => Promise<EmailDictionary>> = {
  en: () => import('../../messages/emails/en.json').then((module) => module.default),
  pt: () => import('../../messages/emails/pt.json').then((module) => module.default),
  fr: () => import('../../messages/emails/fr.json').then((module) => module.default),
};
export const getEmailDictionary = (locale: Locale) => dictionaries[locale]();
