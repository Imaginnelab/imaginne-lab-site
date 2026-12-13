import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccountCard } from '@/components/account/AccountCard';
import { NewPasswordForm } from '@/components/account/NewPasswordForm';
import { getAccountDictionary } from '@/i18n/account-dictionaries';
import { isLocale, localePath } from '@/i18n/config';
import { getCurrentUser } from '@/lib/dal';

type Props = { params: Promise<{ locale: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Opened by the password reset e-mail, whose link has just signed the person in. Without that
// session there is nothing to change: the link was used or expired.
export default async function NewPasswordPage({ params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const [user, dictionary] = await Promise.all([getCurrentUser(), getAccountDictionary(locale)]);
  const copy = dictionary.page;
  if (!user) {
    return <AccountCard title={copy.invalidTitle} text={copy.invalidText}>
      <a className="btn btn-primary account-card-action" href={localePath(locale)}>{copy.goStore}</a>
    </AccountCard>;
  }
  return <AccountCard title={copy.passwordTitle} text={copy.passwordIntro}>
    <NewPasswordForm copy={copy} messages={dictionary.account} email={user.email ?? ''} storeHref={localePath(locale)} />
  </AccountCard>;
}
