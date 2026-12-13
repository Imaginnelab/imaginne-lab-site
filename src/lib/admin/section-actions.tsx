'use server';

import type { ReactNode } from 'react';
import { z } from '@/lib/zod';
import { locales } from '@/i18n/config';
import { getAdmin } from '@/lib/dal';
import { adminSectionNames, adminTabKeys } from '@/lib/admin/tabs';
import { AdminSection } from '@/components/admin/sections/AdminSection';

// Opens a tab of the dashboard the first time it is chosen, without leaving the page: the server
// draws its list and sends it back. Each list checks the caller again and RLS checks in the
// database; this is only the first lock.
const inputSchema = z.object({
  locale: z.enum(locales),
  tab: z.enum(adminSectionNames),
  params: z.record(z.string().max(20), z.string().max(4000)).default({}),
}).strict();

export async function loadAdminSection(input: unknown): Promise<ReactNode> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || !(await getAdmin())) return null;
  const { locale, tab, params } = parsed.data;
  const query = Object.fromEntries(adminTabKeys[tab].filter((key) => key in params).map((key) => [key, params[key]]));
  return <AdminSection locale={locale} tab={tab} query={query} />;
}
