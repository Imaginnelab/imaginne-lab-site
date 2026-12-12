import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { isLocale, localePath } from '@/i18n/config';
import { getCurrentUser } from '@/lib/dal';
import { MfaStep } from '@/components/admin/mfa/MfaStep';
import '@/styles/orders.css';
import '@/styles/mfa.css';

type Props = { params: Promise<{ locale: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

// The second factor of administrators. Only an administrator still at the first factor sees it:
// one who already passed goes to the dashboard, anyone else to the home page.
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
    <MfaStep copy={copy} next={localePath(locale, '/admin')} />
  </article>;
}
