import { z } from '@/lib/zod';
import { locales } from '@/i18n/config';
import { isPhoneForMessage } from './phone';

// Where the contact section points people besides the form. Only these two: no street address.
export const CONTACT_EMAIL = 'imaginnelab@gmail.com';
export const INSTAGRAM_URL = 'https://www.instagram.com/imaginne.lab/';

export const CONTACT_LIMITS = { name: 120, email: 254, phone: 40, message: 4000 } as const;

// No control characters except line breaks in the message.
const plain = /^[^\x00-\x1f\x7f]*$/;
const multiline = /^[^\x00-\x09\x0b\x0c\x0e-\x1f\x7f]*$/;

// The same limits the database enforces (supabase/migrations/20261212_contact_messages.sql).
export const contactSchema = z.strictObject({
  name: z.string().trim().min(1).max(CONTACT_LIMITS.name).regex(plain),
  email: z.string().trim().max(CONTACT_LIMITS.email).pipe(z.email()),
  // Empty, or a number with its calling code and a possible length for that country.
  phone: z.string().trim().max(CONTACT_LIMITS.phone).regex(/^[0-9+()\-.\s]*$/).refine(isPhoneForMessage).default(''),
  message: z.string().trim().min(1).max(CONTACT_LIMITS.message).regex(multiline),
  locale: z.enum(locales),
  // Hidden from people: a bot that fills every field fills this one too.
  website: z.string().max(200).default(''),
});

export type ContactField = 'name' | 'email' | 'phone' | 'message';
export type ContactResult =
  | { ok: true }
  | { ok: false; error: 'invalid'; fields: ContactField[] }
  | { ok: false; error: 'rateLimited' | 'unavailable' | 'attachments' };
