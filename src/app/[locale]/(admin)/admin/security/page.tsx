import { notFound, redirect } from 'next/navigation';
import { isLocale } from '@/i18n/config';
import { adminTabHref } from '@/lib/admin/tabs';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// The Security list is now a tab of the dashboard. Old links and bookmarks land on it, with the
// page and filters they carried; adminTabHref keeps only the keys that tab knows.
export default async function AdminSecurityRedirect({ params, searchParams }: Props) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  if (!isLocale(locale)) notFound();
  const target = adminTabHref(locale, 'security', Object.fromEntries(Object.entries(query).map(([key, value]) => [key, typeof value === 'string' ? value : undefined])));
  redirect(target);
}
