import { expect, test, type BrowserContext } from '@playwright/test';

// Second factor for administrators (SEC-008/SEC-134). Synthetic sessions accepted only by the
// isolated backend; its TOTP code is 123456. No real account or authenticator is used.
const ADMIN = '20000000-0000-4000-8000-000000000001';
const CUSTOMER = '20000000-0000-4000-8000-000000000002';

async function signIn(context: BrowserContext, id: string, aal: 'aal1' | 'aal2') {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: id, aud: 'authenticated', role: 'authenticated', aal, exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id, email: 'mfa@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
    domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

test('an administrator at the first factor sees no dashboard, enrolls an authenticator and then gets in', async ({ page, context }) => {
  await signIn(context, ADMIN, 'aal1');
  for (const path of ['/pt/admin/', '/pt/admin/orders/', '/pt/admin/messages/']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/pt\/admin-verify\/$/);
    await expect(page.locator('#product-new, .admin-orders, .admin-messages')).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confirme que é você');
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
  await expect(page.locator('.mfa-secret code')).toHaveText('ISOL ATED SECR ET23');

  const code = page.getByLabel('Código de 6 dígitos');
  await code.fill('000000');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.locator('#mfa-error')).toContainText('Esse código não funcionou');
  await expect(page).toHaveURL(/\/pt\/admin-verify\/$/);

  await code.fill('123456');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
  await expect(page.locator('#product-new')).toBeVisible();
});

test('the verification page is only for administrators who still need it', async ({ page, context }) => {
  await signIn(context, CUSTOMER, 'aal1');
  await page.goto('/pt/admin-verify/');
  await expect(page).toHaveURL(/\/pt\/$/);
  await page.goto('/pt/admin/');
  await expect(page).toHaveURL(/\/pt\/$/);
});

test('an administrator already at the second factor skips the verification page', async ({ page, context }) => {
  await signIn(context, ADMIN, 'aal2');
  await page.goto('/pt/admin-verify/');
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
});
