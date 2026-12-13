'use server';

import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { isLocale, localePath, type Locale } from '@/i18n/config';
import { takeActionSlot } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { clearLoginFailures, loginAllowed, loginKey, noteLoginFailure } from './throttle';
import { noteSecurityEvent } from '@/lib/security/events';
import { passwordExposed } from './pwned';
import {
  type AccountState, isExistingAccount, newPasswordSchema, resetRequestSchema, signInFailure, signInSchema, signUpFailure, signUpProblem, signUpSchema,
} from './rules';

// Account actions. Each one validates what arrives, talks to the auth server as the visitor
// (publishable key, cookies) and answers with a message key only: no error text, code or
// account detail from the auth server ever reaches the browser.

const text = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export async function signIn(form: FormData): Promise<AccountState> {
  const email = text(form, 'email').trim();
  const parsed = signInSchema.safeParse({ email, password: text(form, 'password') });
  // A malformed address gets the same answer as a wrong password.
  if (!parsed.success) return { ok: false, message: 'credentials', email };
  try {
    // Too many failures for this e-mail from this address, or from this address overall: the
    // password is not even tried (audit 2026-12-12, SEC-001).
    const key = await loginKey(parsed.data.email);
    if (!(await loginAllowed(key))) {
      // Administrators see the blocked attempts (admin → Security); no e-mail or address is kept.
      await noteSecurityEvent('login_throttled');
      return { ok: false, message: 'rate', email };
    }
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error) {
      const message = signInFailure(error.code);
      if (message === 'credentials') await noteLoginFailure(key);
      return { ok: false, message, email };
    }
    await clearLoginFailures(key);
    // The account e-mails (password reset, second factor) are written in this language.
    const locale = text(form, 'locale');
    if (isLocale(locale) && data?.user && data.user.user_metadata?.locale !== locale) {
      try { await supabase.auth.updateUser({ data: { locale } }); } catch { /* Only the e-mail language. */ }
    }
  } catch {
    return { ok: false, message: 'unavailable', email };
  }
  // The header and anything else that depends on who is signed in is rendered again.
  refresh();
  return { ok: true };
}

export async function signUp(form: FormData): Promise<AccountState> {
  const email = text(form, 'email').trim();
  const parsed = signUpSchema.safeParse({
    name: text(form, 'name'), email, password: text(form, 'password'), confirm: text(form, 'confirm'),
  });
  if (!parsed.success) return { ok: false, message: signUpProblem(parsed.error.issues), email };
  if (await passwordExposed(parsed.data.password)) return { ok: false, message: 'pwned', email };
  // Whether the project asks new accounts to confirm their e-mail is a Supabase setting. The
  // answer tells the truth for either case and never says whether the address already had an
  // account (audit SEC-003): with confirmation off both "created" and "already registered" lead
  // to "sign in"; with it on both lead to "check your inbox".
  let confirmsByEmail = false;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: { data: { name: parsed.data.name, locale: accountLocale(text(form, 'locale')) }, emailRedirectTo: await siteUrl(text(form, 'locale')) },
    });
    if (error && !isExistingAccount(error.code)) {
      // The confirmation e-mail could not go out: the auth server's hourly ceiling, or the SMTP
      // server (Resend) refused it, usually because the plan's daily quota is used up.
      const unsent = emailFailure(error);
      if (unsent) await noteSecurityEvent('email_unsent', { email: 'signup_confirmation', reason: unsent });
      return { ok: false, message: signUpFailure(error.code), email };
    }
    confirmsByEmail = !error && !data.session;
    // Registration always ends at the sign-in form, even when no confirmation e-mail is needed.
    if (data.session) await supabase.auth.signOut({ scope: 'local' });
  } catch {
    return { ok: false, message: 'unavailable', email };
  }
  return { ok: true, message: confirmsByEmail ? 'checkEmail' : 'signedUp', email: parsed.data.email };
}
export async function signOut(): Promise<AccountState> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) return { ok: false, message: 'generic' };
  } catch {
    return { ok: false, message: 'unavailable' };
  }
  refresh();
  return { ok: true };
}

// Why the auth server did not send an account e-mail, or null when the error is about something
// else. Supabase answers 500 (unexpected_failure, "Error sending ... email") when its SMTP server
// refuses the message: with Resend's free plan, that is the daily quota being used up.
function emailFailure(error: { code?: string; status?: number; message?: string }): 'limit' | 'send_failed' | null {
  if (error.code === 'over_email_send_rate_limit') return 'limit';
  if (error.code === 'unexpected_failure' || (error.status ?? 0) >= 500 || /sending .*email/i.test(error.message ?? '')) return 'send_failed';
  return null;
}

const accountLocale = (value: string): Locale => (isLocale(value) ? value : 'en');

// This site's address in the visitor's language, built from the request's own host; the auth
// server still checks it against its allow-list. The e-mails themselves link to the fixed site
// address (see supabase/email-templates).
async function siteUrl(locale: string, path = '/'): Promise<string | undefined> {
  const list = await headers();
  const host = list.get('x-forwarded-host') ?? list.get('host');
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return undefined;
  const protocol = list.get('x-forwarded-proto') === 'http' || /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? 'http' : 'https';
  return `${protocol}://${host}${localePath(accountLocale(locale), path)}`;
}

// "Forgot my password". The answer is the same whether the address has an account or not
// (audit SEC-003), and requests are counted per address and network like failed sign-ins, so the
// form cannot be used to flood someone's inbox or the store's sending quota.
export async function requestPasswordReset(form: FormData): Promise<AccountState> {
  const email = text(form, 'email').trim();
  const parsed = resetRequestSchema.safeParse({ email });
  if (!parsed.success) return { ok: false, message: 'invalidEmail', email };
  try {
    const key = await loginKey('reset:' + parsed.data.email);
    if (!(await loginAllowed(key))) {
      await noteSecurityEvent('login_throttled');
      return { ok: false, message: 'rate', email };
    }
    await noteLoginFailure(key);
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: await siteUrl(text(form, 'locale'), '/account/password'),
    });
    const unsent = error ? emailFailure(error) : null;
    if (unsent) await noteSecurityEvent('email_unsent', { email: 'password_reset', reason: unsent });
    if (unsent === 'send_failed') return { ok: false, message: 'unavailable', email };
    if (error?.code === 'over_email_send_rate_limit' || error?.code === 'over_request_rate_limit') return { ok: false, message: 'rate', email };
    if (error && !error.code) return { ok: false, message: 'unavailable', email };
  } catch {
    return { ok: false, message: 'unavailable', email };
  }
  return { ok: true, message: 'resetSent', email: parsed.data.email };
}

// The new password, on the page the reset e-mail opens (the link signed the person in). An
// account with a second factor confirms its 6-digit code first: Supabase only changes the
// password of such an account at aal2.
export async function updatePassword(form: FormData): Promise<AccountState> {
  const parsed = newPasswordSchema.safeParse({ password: text(form, 'password'), confirm: text(form, 'confirm'), code: text(form, 'code').replace(/\s/g, '') });
  if (!parsed.success) return { ok: false, message: parsed.error.issues.some((issue) => issue.path[0] === 'confirm') ? 'mismatch' : parsed.error.issues.some((issue) => issue.path[0] === 'code') ? 'mfaInvalid' : 'weak' };
  if (await passwordExposed(parsed.data.password)) return { ok: false, message: 'pwned' };
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { ok: false, message: 'resetExpired' };
    const level = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level.data?.nextLevel === 'aal2' && level.data.currentLevel !== 'aal2') {
      if (!parsed.data.code) return { ok: false, message: 'mfaCode' };
      if (!(await takeActionSlot('mfa_verify'))) return { ok: false, message: 'rate' };
      const factors = await supabase.auth.mfa.listFactors();
      const factor = factors.data?.totp.find((item) => item.status === 'verified');
      if (!factor) return { ok: false, message: 'generic' };
      const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data.code });
      if (verified.error) return { ok: false, message: verified.error.status === 429 ? 'rate' : 'mfaInvalid' };
    }
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) return { ok: false, message: error.code === 'same_password' ? 'samePassword' : error.code === 'weak_password' ? 'weak' : error.code === 'reauthentication_needed' || error.code === 'session_not_found' ? 'resetExpired' : 'generic' };
  } catch {
    return { ok: false, message: 'unavailable' };
  }
  refresh();
  return { ok: true, message: 'passwordChanged' };
}
