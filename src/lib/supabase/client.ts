import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/types/database';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/env';
import { sessionCookieOptions } from './cookies';

// Browser client: the session lives in cookies, so the server sees the same user.
export function createClient() {
  return createBrowserClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { cookieOptions: sessionCookieOptions() });
}