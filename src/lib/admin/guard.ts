import 'server-only';
import { redirect } from 'next/navigation';
import { localePath, type Locale } from '@/i18n/config';
import { getCurrentUser, type CurrentUser } from '@/lib/dal';

// The lock of every admin page. An administrator who has not passed MFA in this session goes to
// the verification step; anyone else goes to the home page. Nothing of the page is rendered.
export async function requireAdminPage(locale: Locale): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (user?.isAdmin && user.mfa) return user;
  redirect(user?.isAdmin ? localePath(locale, '/admin-verify') : localePath(locale));
}
