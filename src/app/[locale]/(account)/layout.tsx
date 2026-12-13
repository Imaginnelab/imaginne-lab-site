import { notFound } from 'next/navigation';
import { isLocale } from '@/i18n/config';
import '@/styles/account-page.css';

type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

// The pages the account e-mails open (address confirmed, new password). Outside the store's
// layout on purpose: they work the same while the site is under maintenance.
export default async function AccountLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <>
    <link rel="preload" href="/assets/fonts/outfit-variable.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
    <main className="account-page">{children}</main>
  </>;
}
