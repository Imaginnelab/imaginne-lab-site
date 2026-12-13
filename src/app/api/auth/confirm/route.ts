import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { isLocale, localePath, type Locale } from '@/i18n/config';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

// Where the account e-mails lead (supabase/email-templates): confirm a new account or open a
// password reset. The one-time token is checked by the auth server, which also signs the person
// in. The answer is always a redirect to a fixed page of this site, never to an address taken
// from the request.
const TYPES = { email: 'confirmed', signup: 'confirmed', recovery: 'password' } as const;
const TOKEN = /^(pkce_)?[0-9a-f]{20,128}$/i;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const lang = params.get('lang') ?? '';
  const locale: Locale = isLocale(lang) ? lang : 'en';
  const type = params.get('type') ?? '';
  const token = params.get('token_hash') ?? '';
  const page = (path: string, invalid = false) => {
    const response = NextResponse.redirect(new URL(localePath(locale, path) + (invalid ? '?invalid=1' : ''), request.url), 303);
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  };
  if (!Object.hasOwn(TYPES, type) || !TOKEN.test(token)) return page('/account/confirmed', true);
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: token });
    if (error) return page('/account/confirmed', true);
  } catch {
    return page('/account/confirmed', true);
  }
  return page('/account/' + TYPES[type as keyof typeof TYPES]);
}
