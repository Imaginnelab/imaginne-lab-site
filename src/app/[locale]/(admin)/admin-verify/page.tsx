import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { isLocale, localePath } from '@/i18n/config';
import { getCurrentUser } from '@/lib/dal';
import { MfaStep } from '@/components/admin/mfa/MfaStep';
import { NavigationLink } from '@/components/navigation/NavigationLink';
import '@/styles/orders.css';
import '@/styles/mfa.css';

type Props = { params: Promise<{ locale: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

// The second factor of administrators: required when the site says so, otherwise optional
// (set it up ahead of time). One who already passed goes to the dashboard, anyone else home.
export default async function AdminVerifyPage({ params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const user = await getCurrentUser();
  if (!user?.isAdmin) redirect(localePath(locale));
  if (user.mfa) redirect(localePath(locale, '/admin'));
  const copy = (await getAdminDictionary(locale)).mfa;
  return <article className="orders-page mfa-page wrap">
    <h1>{copy.title}</h1>
    <p className="orders-intro">{copy.intro}</p>
    {/* While the site does not require it, the step is optional: the administrator may leave. */}
    {!user.mfaRequired ? <p className="mfa-optional">{copy.optionalIntro} <NavigationLink href={localePath(locale, '/admin')}>{copy.skip}</NavigationLink></p> : null}
    <MfaStep copy={copy} next={localePath(locale, '/admin')} />
  </article>;
}
