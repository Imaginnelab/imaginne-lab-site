import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccountCard } from '@/components/account/AccountCard';
import { getAccountDictionary } from '@/i18n/account-dictionaries';
import { isLocale, localePath } from '@/i18n/config';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ invalid?: string | string[] }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Where the confirmation e-mail lands once the address is confirmed, or when its link failed.
export default async function ConfirmedPage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const invalid = (await searchParams).invalid === '1';
  const copy = (await getAccountDictionary(locale)).page;
  return <AccountCard title={invalid ? copy.invalidTitle : copy.confirmedTitle} text={invalid ? copy.invalidText : copy.confirmedText}>
    <a className="btn btn-primary account-card-action" href={localePath(locale)}>{copy.goStore}</a>
  </AccountCard>;
}
