'use client';
import { NavigationLink } from '@/components/navigation/NavigationLink';

import { type FormEvent, useEffect, useRef, useState, useTransition } from 'react';
import type { AccountDictionary } from '@/i18n/account-dictionaries';
import type { Locale } from '@/i18n/config';
import { requestPasswordReset, signIn, signOut, signUp } from '@/lib/auth/actions';
import type { AccountView } from '@/lib/auth/profile';
import { EmailText } from '@/components/site/EmailText';
import { ClippedText } from '@/components/site/ClippedText';

type Props = {
  // Who is signed in, as decided on the server: the first paint is already right (no avatar flash).
  user: AccountView | null;
  t: AccountDictionary['account'];
  locale: Locale;
  adminHref: string;
  // "nav": the header button (sign in / avatar). "maintenance": the plain button of the maintenance screen.
  variant?: 'nav' | 'maintenance';
  label?: string;
};

type Mode = 'login' | 'signup' | 'forgot';
// After a reset link or a sign-up: the "check your inbox" screen, for this address.
type Sent = { kind: 'reset' | 'signup'; email: string };

// An envelope taking in its letter, closing, and a small check: drawn once, still when the
// visitor prefers less motion.
function MailSent() {
  return <svg className="auth-sent-art" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
    <circle className="auth-sent-halo" cx="48" cy="48" r="44" />
    <g className="auth-sent-letter"><rect x="31" y="22" width="34" height="30" rx="3" /><path d="M37 31h22M37 37h22M37 43h14" /></g>
    <rect className="auth-sent-body" x="22" y="42" width="52" height="32" rx="5" />
    <path className="auth-sent-fold" d="M23 72 41 57M73 72 55 57" />
    <path className="auth-sent-flap" d="M22.5 44 48 61l25.5-17" />
    <g className="auth-sent-badge"><circle cx="72" cy="70" r="11" /><path d="m67 70 3.5 3.5L77 67" /></g>
  </svg>;
}

// The account button and its dialog: sign in, sign up, "My account" and sign out.
// Markup and classes are the ones of the previous site, so the existing CSS applies unchanged.
export function AccountMenu({ user, t, locale, adminHref, variant = 'nav', label }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [message, setMessage] = useState('');
  const [toast, setToast] = useState('');
  const [sent, setSent] = useState<Sent | null>(null);
  const [pending, startTransition] = useTransition();
  const [leaving, startLeaving] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const logout = useRef<HTMLButtonElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wasSignedIn = useRef(!!user);

  const busy = pending || leaving;
  const registration = mode === 'signup';
  const forgot = mode === 'forgot';
  const field = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement | null;

  useEffect(() => () => clearTimeout(toastTimer.current), []);
  // The new screen's title takes the focus, so it is read out and focus is not left on a hidden form.
  useEffect(() => { if (sent) document.getElementById('auth-title')?.focus(); }, [sent]);

  // After signing out with the dialog open, the form comes back with the e-mail field ready.
  useEffect(() => {
    if (wasSignedIn.current && !user && dialog.current?.open) field('email')?.focus();
    wasSignedIn.current = !!user;
  }, [user]);

  function dismissToast() {
    clearTimeout(toastTimer.current);
    setToast('');
  }
  function showToast(text: string) {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(''), 5000);
  }

  function open() {
    document.body.classList.remove('nav-open');
    dialog.current?.showModal();
    (user ? logout.current : field(registration ? 'name' : 'email'))?.focus();
  }

  function closed() {
    dismissToast();
    setSent(null);
    const password = field('password');
    const confirm = field('confirm');
    if (password) password.value = '';
    if (confirm) confirm.value = '';
    if (!busy) { setMessage(''); setMode('login'); }
    trigger.current?.focus();
  }

  function switchMode(to?: Mode) {
    dismissToast();
    setSent(null);
    setMessage('');
    const password = field('password');
    const confirm = field('confirm');
    if (password) password.value = '';
    if (confirm) { confirm.value = ''; confirm.setCustomValidity(''); }
    const next: Mode = to ?? (registration || forgot ? 'login' : 'signup');
    setMode(next);
    // The name field is enabled by the render that follows.
    requestAnimationFrame(() => field(next === 'signup' ? 'name' : 'email')?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const target = event.currentTarget;
    const name = field('name');
    const confirm = field('confirm');
    if (registration && name && !name.value.trim()) {
      name.setCustomValidity(t.nameRequired);
      target.reportValidity();
      return;
    }
    if (registration && confirm && field('password')?.value !== confirm.value) {
      confirm.setCustomValidity(t.mismatch);
      target.reportValidity();
      return;
    }
    // Read before the fields are disabled for the wait.
    const data = new FormData(target);
    dismissToast();
    setMessage('');
    startTransition(async () => {
      const result = await (registration ? signUp(data) : forgot ? requestPasswordReset(data) : signIn(data));
      if (!result.ok) {
        setMessage(t[result.message ?? 'generic']);
        return;
      }
      if (forgot) {
        // The "check your inbox" screen; the sign-in form behind it keeps the address.
        setMode('login');
        setSent({ kind: 'reset', email: result.email ?? '' });
        return;
      }
      target.reset();
      if (registration && result.message === 'checkEmail') {
        setMode('login');
        const email = field('email');
        if (email) email.value = result.email ?? '';
        setSent({ kind: 'signup', email: result.email ?? '' });
        return;
      }
      if (registration) {
        setMode('login');
        const email = field('email');
        if (email) email.value = result.email ?? '';
        showToast(t[result.message ?? 'checkEmail']);
        field('password')?.focus();
      } else {
        // Signed in: go straight from the form to the page as that user. The button keeps its
        // spinner and the brand animation covers the reload, so the screen behind the dialog
        // (the maintenance notice, for instance) is never shown again in between.
        await enterSignedIn();
      }
    });
  }

  function enterSignedIn(): Promise<never> {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let overlay = document.getElementById('page-transition');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'page-transition';
      overlay.className = 'page-transition';
      overlay.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.className = 'page-transition-text';
      text.textContent = 'Imaginne Lab';
      overlay.append(text);
      document.body.append(overlay);
    }
    if (!still) {
      overlay.classList.remove('is-fading');
      overlay.classList.add('is-visible', 'is-writing');
      try { sessionStorage.setItem('imaginne-transition', 'out'); } catch { /* The reload still works. */ }
      // A modal dialog sits above everything, so it leaves once the animation covers the page.
      dialog.current?.close();
    }
    setTimeout(() => window.location.reload(), still ? 0 : 900);
    // Never resolves: the form stays busy until the new page replaces this one.
    return new Promise<never>(() => {});
  }

  function leave() {
    if (busy) return;
    setMessage('');
    startLeaving(async () => {
      const result = await signOut();
      if (!result.ok) setMessage(t[result.message ?? 'generic']);
      else setMode('login');
    });
  }

  const accountLabel = user ? `${t.account}${user.name ? `: ${user.name}` : ''}` : t.login;

  return (
    <>
      {variant === 'maintenance' ? (
        <button ref={trigger} className="maintenance-login" type="button" aria-haspopup="dialog" aria-controls="auth-dialog" onClick={open}>
          {label}
        </button>
      ) : (
        <button
          ref={trigger}
          className={`auth-trigger btn btn-ghost btn-sm${user ? ' is-authenticated' : ''}`}
          type="button"
          data-auth-open
          aria-haspopup="dialog"
          aria-controls="auth-dialog"
          aria-label={accountLabel}
          title={user ? user.name || t.account : t.login}
          onClick={open}
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-8a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM3 22v-3a7 7 0 0 1 7-7h4a7 7 0 0 1 7 7v3h-2v-3a5 5 0 0 0-5-5h-4a5 5 0 0 0-5 5v3Z" />
          </svg>
          <span>{user ? user.initials : t.login}</span>
        </button>
      )}
      <dialog ref={dialog} className="auth-dialog" id="auth-dialog" aria-labelledby="auth-title" aria-busy={busy} onClose={closed}>
        <button type="button" className="auth-close" aria-label={t.close} onClick={() => dialog.current?.close()}>×</button>
        <p className="eyebrow">Imaginne Lab</p>
        <h2 id="auth-title" tabIndex={-1}>{user ? t.account : sent ? t.sentTitle : registration ? t.signup : forgot ? t.forgotTitle : t.login}</h2>
        {forgot && !user && !sent ? <p className="auth-intro">{t.forgotIntro}</p> : null}
        {sent && !user ? <div className="auth-sent" role="status">
          <MailSent />
          <p className="auth-sent-text">{(sent.kind === 'reset' ? t.resetSentTo : t.signupSentTo).split('{email}').map((piece, index) =>
            <span key={index}>{index ? <strong><EmailText value={sent.email} /></strong> : null}{piece}</span>)}</p>
          <p className="auth-sent-hint">{t.sentHint}</p>
          <button type="button" className="btn btn-primary" onClick={() => {
            const email = sent.email;
            switchMode('login');
            requestAnimationFrame(() => { const input = field('email'); if (input) input.value = email; field('password')?.focus(); });
          }}>{t.backToLogin}</button>
          <button type="button" className="auth-sent-other" onClick={() => switchMode(sent.kind === 'reset' ? 'forgot' : 'signup')}>{t.otherEmail}</button>
        </div> : null}
        <div className="auth-toast" role="status" aria-live="polite" aria-atomic="true" hidden={!toast}>
          <button type="button" aria-label={toast ? `${toast} — ${t.close}` : undefined} onClick={dismissToast}>
            <span>{toast}</span>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <form
          method="post"
          ref={form}
          className={`auth-form${registration ? ' is-registration' : ''}`}
          hidden={!!user || !!sent}
          onSubmit={submit}
          onInput={() => { field('confirm')?.setCustomValidity(''); field('name')?.setCustomValidity(''); }}
        >
          <fieldset disabled={busy}>
            <input type="hidden" name="locale" value={locale} />
            <label data-registration hidden={!registration}>
              {t.name}
              <input name="name" autoComplete="name" maxLength={100} required={registration} disabled={!registration} />
            </label>
            <label>
              {t.email}
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label hidden={forgot}>
              {t.password}
              <input
                name="password"
                type="password"
                required={!forgot}
                disabled={forgot}
                minLength={registration ? 8 : 1}
                autoComplete={registration ? 'new-password' : 'current-password'}
                aria-describedby={registration ? 'auth-password-hint' : undefined}
              />
            </label>
            <small data-registration id="auth-password-hint" hidden={!registration}>{t.hint}</small>
            <button type="button" className="auth-forgot" hidden={mode !== 'login'} onClick={() => switchMode('forgot')}>{t.forgot}</button>
            <label data-registration hidden={!registration}>
              {t.confirm}
              <input name="confirm" type="password" autoComplete="new-password" required={registration} disabled={!registration} />
            </label>
            <button className="btn btn-primary" type="submit" aria-busy={pending || undefined}>
              {pending ? t.wait : registration ? t.signup : forgot ? t.sendLink : t.login}
            </button>
          </fieldset>
        </form>
        <div className="auth-account" hidden={!user}>
          <div className="auth-identity">
            <span className="auth-avatar" aria-hidden="true">{user?.initials}</span>
            <div>
              {user?.name ? <ClippedText className="auth-full-name" text={user.name} /> : null}
              {user?.email ? <ClippedText className="auth-email" text={user.email} email /> : null}
            </div>
          </div>
          <div className="auth-account-actions">
            <NavigationLink className="btn btn-primary auth-admin" href={adminHref} hidden={!user?.isAdmin}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4 5h7v8H4zM13 5h7v5h-7zM13 12h7v7h-7zM4 15h7v4H4z" />
              </svg>
              <span>{t.admin}</span>
            </NavigationLink>
            <button ref={logout} className="btn btn-ghost" type="button" disabled={busy} aria-busy={leaving || undefined} onClick={leave}>
              {leaving ? t.wait : t.logout}
            </button>
          </div>
        </div>
        <p className={`auth-message${message ? ' is-error' : ''}`} role="status" aria-live="polite" aria-atomic="true">{message}</p>
        <p className="auth-switch" hidden={!!user || !!sent}>
          <span>{registration || forgot ? '' : t.invitation}</span>{' '}
          <button type="button" disabled={busy} onClick={() => switchMode()}>{forgot ? t.backToLogin : registration ? t.back : t.register}</button>
        </p>
      </dialog>
    </>
  );
}
