// The session cookies leave @supabase/ssr without the Secure flag. In production they must only
// ever travel over HTTPS (audit 2026-12-12, SEC-076). Local development runs on plain http.
export function sessionCookieOptions(nodeEnv = process.env.NODE_ENV) {
  return { path: '/', sameSite: 'lax' as const, secure: nodeEnv === 'production' };
}
