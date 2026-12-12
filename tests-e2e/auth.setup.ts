import { expect, test as setup } from '@playwright/test';
import { ADMIN_STATE } from '../playwright.config';
import { totp } from './totp';

// Signs in once through the real dialog and keeps the session for the admin tests. The
// credentials come from .env.e2e.local and are never written to a report or a trace.
setup.use({ trace: 'off' });

setup('sign in as the test administrator', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-auth-open], .maintenance-login').first().click();
  const dialog = page.locator('#auth-dialog');
  await dialog.locator('input[name="email"]').fill(process.env.E2E_ADMIN_EMAIL ?? '');
  await dialog.locator('input[name="password"]').fill(process.env.E2E_ADMIN_PASSWORD ?? '');
  await dialog.locator('button[type="submit"]').click();
  // From the form straight to the site: the brand animation covers the reload, and the
  // maintenance notice behind the dialog is never left showing on its own.
  await expect(page.locator('#page-transition.is-visible')).toBeVisible({ timeout: 20_000 });
  await expect(dialog).toBeHidden();
  // The sign-in reloads the page behind the brand animation; wait for that before moving on.
  await expect(page.locator('#page-transition.is-visible')).toBeHidden({ timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  // The authenticator is optional while nobody requires it (admin → Security): the first
  // factor opens the dashboard. The temporary account then enrolls on its own, as an
  // administrator would; its factor is deleted together with the account.
  await page.goto('/pt/admin/');
  await expect(page).toHaveURL(/\/pt\/admin\/$/, { timeout: 20_000 });
  await expect(page.locator('#product-new')).toBeVisible();
  await page.goto('/pt/admin-verify/');
  await expect(page.locator('.mfa-optional')).toBeVisible({ timeout: 20_000 });
  // A fresh temporary account enrolls; one that already has a factor (a second run before it
  // was deleted) shows no key, and the run stops here: delete the account and create it again.
  const secret = (await page.locator('.mfa-secret code').textContent({ timeout: 20_000 }))?.replace(/\s/g, '') ?? '';
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  const code = page.getByLabel('Código de 6 dígitos');
  await code.fill('000000');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.locator('#mfa-error')).toContainText('Esse código não funcionou');
  // A fresh code, not one about to roll over.
  if (Date.now() / 1000 % 30 > 25) await page.waitForTimeout(6_000);
  await code.fill(totp(secret));
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page).toHaveURL(/\/pt\/admin\/$/, { timeout: 20_000 });
  await expect(page.locator('#product-new')).toBeVisible();
  // At the second factor the header shows the avatar and an administrator sees the site itself.
  await page.goto('/');
  await expect(page.locator('[data-auth-open].is-authenticated')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('main section').first()).toBeVisible();
  await page.context().storageState({ path: ADMIN_STATE });
});