import { expect, test } from '@playwright/test';

// The production build marks the Supabase session cookies Secure (audit 2026-12-12, SEC-005/076).
test('session cookies written by a real sign-in are Secure and SameSite=Lax', async ({ page, context }) => {
  await page.goto('/pt/admin/');
  const session = (await context.cookies()).filter((cookie) => /^sb-.+-auth-token/.test(cookie.name));
  expect(session.length).toBeGreaterThan(0);
  for (const cookie of session) {
    expect(cookie.secure).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
  }
});
