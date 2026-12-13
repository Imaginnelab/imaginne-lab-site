// Builds the account e-mails that Supabase Auth sends (confirm the address, reset the password,
// second factor...) with the same look as the order e-mails, in English, Portuguese and French.
//
//   node scripts/email/auth-templates.mts            writes supabase/email-templates/
//   node scripts/email/auth-templates.mts --preview  also writes one preview page per e-mail and language
//
// Supabase keeps one template per e-mail, so each file holds the three languages and picks one
// with the account's `locale` (user metadata, set at sign-up and at each sign-in); English when
// it is missing. The files are Go templates: {{ ... }} is filled in by Supabase when it sends.
// They are applied to the project with the Management API (auth config, mailer_templates_*).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emailLayout, emailPanel, esc } from '../../src/lib/email/layout.ts';

type Lang = 'en' | 'pt' | 'fr';
const LANGS: Lang[] = ['en', 'pt', 'fr'];
const HTML_LANG: Record<Lang, string> = { en: 'en', pt: 'pt-BR', fr: 'fr' };
const CONTACT = 'imaginnelab@gmail.com';

type Copy = { subject: string; preheader: string; eyebrow: string; title: string; text: string; button?: string; notes: string[]; code?: boolean };
type Mail = { key: string; link?: (lang: Lang) => string; copy: Record<Lang, Copy> };

const confirmLink = (type: string) => (lang: Lang) => `{{ .SiteURL }}/api/auth/confirm/?token_hash={{ .TokenHash }}&type=${type}&lang=${lang}`;
const expires = { en: 'The link is valid for 1 hour and works only once.', pt: 'O link vale por 1 hora e só pode ser usado uma vez.', fr: 'Le lien est valide pendant 1 heure et ne fonctionne qu’une seule fois.' };

const mails: Mail[] = [
  { key: 'confirmation', link: confirmLink('email'), copy: {
    pt: { subject: 'Confirme seu e-mail na Imaginne Lab', preheader: 'Falta só um passo para ativar sua conta.', eyebrow: 'Bem-vindo(a)!', title: 'Confirme seu e-mail',
      text: 'Que bom ter você por aqui! Toque no botão abaixo para confirmar seu e-mail e ativar sua conta na Imaginne Lab.', button: 'Confirmar meu e-mail',
      notes: [expires.pt, 'Se você não criou uma conta na Imaginne Lab, é só ignorar este e-mail.'] },
    en: { subject: 'Confirm your email at Imaginne Lab', preheader: 'One last step to activate your account.', eyebrow: 'Welcome!', title: 'Confirm your email',
      text: 'We are so glad you are here! Tap the button below to confirm your email and activate your Imaginne Lab account.', button: 'Confirm my email',
      notes: [expires.en, 'If you did not create an Imaginne Lab account, just ignore this email.'] },
    fr: { subject: 'Confirmez votre courriel chez Imaginne Lab', preheader: 'Une dernière étape pour activer votre compte.', eyebrow: 'Bienvenue!', title: 'Confirmez votre courriel',
      text: 'Nous sommes ravis de vous compter parmi nous! Touchez le bouton ci-dessous pour confirmer votre courriel et activer votre compte Imaginne Lab.', button: 'Confirmer mon courriel',
      notes: [expires.fr, 'Si vous n’avez pas créé de compte Imaginne Lab, ignorez simplement ce courriel.'] },
  } },
  { key: 'recovery', link: confirmLink('recovery'), copy: {
    pt: { subject: 'Redefina sua senha da Imaginne Lab', preheader: 'Use o link para criar uma nova senha.', eyebrow: 'Segurança da conta', title: 'Vamos criar uma nova senha',
      text: 'Recebemos um pedido para redefinir a senha da sua conta. Toque no botão abaixo para escolher uma nova.', button: 'Criar nova senha',
      notes: [expires.pt, 'Se não foi você, ignore este e-mail: sua senha continua a mesma.'] },
    en: { subject: 'Reset your Imaginne Lab password', preheader: 'Use the link to create a new password.', eyebrow: 'Account security', title: 'Let’s create a new password',
      text: 'We received a request to reset your account password. Tap the button below to choose a new one.', button: 'Create a new password',
      notes: [expires.en, 'If this was not you, ignore this email: your password stays the same.'] },
    fr: { subject: 'Réinitialisez votre mot de passe Imaginne Lab', preheader: 'Utilisez le lien pour créer un nouveau mot de passe.', eyebrow: 'Sécurité du compte', title: 'Créons un nouveau mot de passe',
      text: 'Nous avons reçu une demande de réinitialisation du mot de passe de votre compte. Touchez le bouton ci-dessous pour en choisir un nouveau.', button: 'Créer un mot de passe',
      notes: [expires.fr, 'Si ce n’était pas vous, ignorez ce courriel : votre mot de passe reste le même.'] },
  } },
  { key: 'mfa_factor_enrolled_notification', link: () => '{{ .SiteURL }}', copy: {
    pt: { subject: 'Verificação em duas etapas ativada', preheader: 'Sua conta ficou mais protegida.', eyebrow: 'Segurança da conta', title: 'Verificação em duas etapas ativada',
      text: 'Um novo método de verificação foi adicionado à conta {{ .Email }}. A partir de agora, além da senha, pediremos o código do seu app autenticador para entrar.', button: 'Ir para a loja',
      notes: ['Não foi você? Redefina sua senha agora em “Esqueci minha senha” e fale com a gente.'] },
    en: { subject: 'Two-step verification turned on', preheader: 'Your account is now better protected.', eyebrow: 'Account security', title: 'Two-step verification is on',
      text: 'A new verification method was added to the account {{ .Email }}. From now on, besides your password, we will ask for the code from your authenticator app to sign in.', button: 'Go to the store',
      notes: ['Not you? Reset your password now with “Forgot my password” and contact us.'] },
    fr: { subject: 'Vérification en deux étapes activée', preheader: 'Votre compte est maintenant mieux protégé.', eyebrow: 'Sécurité du compte', title: 'Vérification en deux étapes activée',
      text: 'Une nouvelle méthode de vérification a été ajoutée au compte {{ .Email }}. Désormais, en plus de votre mot de passe, nous vous demanderons le code de votre application d’authentification.', button: 'Aller à la boutique',
      notes: ['Ce n’était pas vous? Réinitialisez votre mot de passe avec « Mot de passe oublié » et écrivez-nous.'] },
  } },
  { key: 'email_change', link: () => '{{ .ConfirmationURL }}', copy: {
    pt: { subject: 'Confirme seu novo e-mail', preheader: 'Confirme o novo endereço da sua conta.', eyebrow: 'Segurança da conta', title: 'Confirme seu novo e-mail',
      text: 'Para usar {{ .NewEmail }} na sua conta Imaginne Lab, confirme no botão abaixo.', button: 'Confirmar novo e-mail',
      notes: [expires.pt, 'Se você não pediu essa troca, ignore este e-mail e redefina sua senha.'] },
    en: { subject: 'Confirm your new email', preheader: 'Confirm the new address of your account.', eyebrow: 'Account security', title: 'Confirm your new email',
      text: 'To use {{ .NewEmail }} on your Imaginne Lab account, confirm with the button below.', button: 'Confirm new email',
      notes: [expires.en, 'If you did not ask for this change, ignore this email and reset your password.'] },
    fr: { subject: 'Confirmez votre nouveau courriel', preheader: 'Confirmez la nouvelle adresse de votre compte.', eyebrow: 'Sécurité du compte', title: 'Confirmez votre nouveau courriel',
      text: 'Pour utiliser {{ .NewEmail }} avec votre compte Imaginne Lab, confirmez avec le bouton ci-dessous.', button: 'Confirmer le courriel',
      notes: [expires.fr, 'Si vous n’avez pas demandé ce changement, ignorez ce courriel et réinitialisez votre mot de passe.'] },
  } },
  { key: 'magic_link', link: () => '{{ .ConfirmationURL }}', copy: {
    pt: { subject: 'Seu link de acesso à Imaginne Lab', preheader: 'Entre na sua conta com um toque.', eyebrow: 'Acesso à conta', title: 'Seu link de acesso',
      text: 'Toque no botão abaixo para entrar na sua conta Imaginne Lab.', button: 'Entrar na minha conta', notes: [expires.pt, 'Se não foi você, ignore este e-mail.'] },
    en: { subject: 'Your Imaginne Lab sign-in link', preheader: 'Sign in to your account with one tap.', eyebrow: 'Account access', title: 'Your sign-in link',
      text: 'Tap the button below to sign in to your Imaginne Lab account.', button: 'Sign in to my account', notes: [expires.en, 'If this was not you, ignore this email.'] },
    fr: { subject: 'Votre lien de connexion Imaginne Lab', preheader: 'Connectez-vous à votre compte en un geste.', eyebrow: 'Accès au compte', title: 'Votre lien de connexion',
      text: 'Touchez le bouton ci-dessous pour vous connecter à votre compte Imaginne Lab.', button: 'Me connecter', notes: [expires.fr, 'Si ce n’était pas vous, ignorez ce courriel.'] },
  } },
  { key: 'reauthentication', copy: {
    pt: { subject: 'Seu código de verificação: {{ .Token }}', preheader: 'Use este código para confirmar que é você.', eyebrow: 'Segurança da conta', title: 'Seu código de verificação',
      text: 'Use o código abaixo para confirmar que é você.', code: true, notes: ['O código expira em pouco tempo. Se não foi você, ignore este e-mail.'] },
    en: { subject: 'Your verification code: {{ .Token }}', preheader: 'Use this code to confirm it is you.', eyebrow: 'Account security', title: 'Your verification code',
      text: 'Use the code below to confirm it is you.', code: true, notes: ['The code expires shortly. If this was not you, ignore this email.'] },
    fr: { subject: 'Votre code de vérification : {{ .Token }}', preheader: 'Utilisez ce code pour confirmer votre identité.', eyebrow: 'Sécurité du compte', title: 'Votre code de vérification',
      text: 'Utilisez le code ci-dessous pour confirmer votre identité.', code: true, notes: ['Le code expire rapidement. Si ce n’était pas vous, ignorez ce courriel.'] },
  } },
];

const footer: Record<Lang, { tagline: string; help: string; site: string }> = {
  pt: { tagline: 'Presentes personalizados impressos em 3D', help: `Ficou com alguma dúvida? Escreva para <a href="mailto:${CONTACT}" style="color:#545B48">${CONTACT}</a>.`, site: 'imaginnelab.com' },
  en: { tagline: 'Personalised 3D-printed gifts', help: `Questions? Write to <a href="mailto:${CONTACT}" style="color:#545B48">${CONTACT}</a>.`, site: 'imaginnelab.com' },
  fr: { tagline: 'Cadeaux personnalisés imprimés en 3D', help: `Une question? Écrivez à <a href="mailto:${CONTACT}" style="color:#545B48">${CONTACT}</a>.`, site: 'imaginnelab.com' },
};
// The store's home in each language (English has no prefix).
const home = (lang: Lang) => '{{ .SiteURL }}' + (lang === 'en' ? '/' : `/${lang}/`);

// Text is escaped, then the Go actions it carries are put back as they were.
const text = (value: string) => esc(value).replace(/\{\{ \.(\w+) \}\}/g, '{{ .$1 }}');

function variant(mail: Mail, lang: Lang): string {
  const copy = mail.copy[lang];
  return emailLayout({
    lang: HTML_LANG[lang], preheader: text(copy.preheader), eyebrow: text(copy.eyebrow), title: text(copy.title), paragraphs: [text(copy.text)],
    body: copy.code ? emailPanel([{ label: '<span style="display:block;text-align:center;font-size:32px;font-weight:700;letter-spacing:.3em;padding-left:.3em;color:#1C2118">{{ .Token }}</span>', value: '' }]) : undefined,
    button: copy.button && mail.link ? { label: text(copy.button), href: mail.link(lang) } : undefined,
    notes: copy.notes.map(text), footer: { tagline: text(footer[lang].tagline), help: footer[lang].help, site: footer[lang].site },
    siteUrl: home(lang), mascotUrl: '{{ .SiteURL }}/assets/img/email-mascot.png',
  });
}

// One template, three languages. `with` skips a missing or empty locale; English is the default.
const pick = (parts: Record<Lang, string>) =>
  '{{ $l := "en" }}{{ with .Data.locale }}{{ $l = . }}{{ end }}'
  + `{{ if eq $l "pt" }}${parts.pt}{{ else if eq $l "fr" }}${parts.fr}{{ else }}${parts.en}{{ end }}`;

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'supabase/email-templates');
mkdirSync(out, { recursive: true });
const subjects: Record<string, string> = {};
for (const mail of mails) {
  const parts = Object.fromEntries(LANGS.map((lang) => [lang, variant(mail, lang)])) as Record<Lang, string>;
  writeFileSync(path.join(out, mail.key + '.html'), pick(parts) + '\n');
  subjects[mail.key] = pick(Object.fromEntries(LANGS.map((lang) => [lang, mail.copy[lang].subject])) as Record<Lang, string>);
}
writeFileSync(path.join(out, 'subjects.json'), JSON.stringify(subjects, null, 2) + '\n');

// Previews: the Go actions replaced by sample values, one page per e-mail and language.
if (process.argv.includes('--preview')) {
  const dir = process.argv[process.argv.indexOf('--preview') + 1] ?? path.join(root, 'supabase/email-templates/preview');
  mkdirSync(dir, { recursive: true });
  const sample: Record<string, string> = { SiteURL: 'https://www.imaginnelab.com', TokenHash: 'pkce_0123456789abcdef0123456789abcdef0123456789abcdef01234567',
    Email: 'cliente@exemplo.com', NewEmail: 'novo@exemplo.com', Token: '48213907', ConfirmationURL: 'https://www.imaginnelab.com/' };
  for (const mail of mails) for (const lang of LANGS) {
    writeFileSync(path.join(dir, `auth-${mail.key}-${lang}.html`), variant(mail, lang).replace(/\{\{ \.(\w+) \}\}/g, (_, key: string) => sample[key] ?? ''));
  }
}
