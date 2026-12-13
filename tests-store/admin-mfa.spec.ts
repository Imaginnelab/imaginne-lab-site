import { expect, test, type BrowserContext } from '@playwright/test';

// Second factor for administrators (SEC-008/SEC-134): optional by default, required once an
// administrator switches it on in the dashboard's two-step accordion. Synthetic sessions accepted only by the
// isolated backend; its TOTP code is 123456. Serial: the steps share the backend's setting.
const ADMIN = '20000000-0000-4000-8000-000000000001';
const CUSTOMER = '20000000-0000-4000-8000-000000000002';
test.describe.configure({ mode: 'serial' });

async function signIn(context: BrowserContext, id: string, aal: 'aal1' | 'aal2') {
  await context.clearCookies();
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: id, aud: 'authenticated', role: 'authenticated', aal, exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id, email: 'mfa@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
    domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

test('optional by default: the first factor opens the dashboard, and the switch sets up the authenticator in place', async ({ page, context }) => {
  await signIn(context, ADMIN, 'aal1');
  await page.goto('/pt/admin/');
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
  await expect(page.locator('#product-new')).toBeVisible();
  // The verification page says it is optional and can be skipped.
  await page.goto('/pt/admin-verify/');
  await expect(page.locator('.mfa-optional')).toContainText('opcional');
  await expect(page.getByRole('link', { name: 'Agora não, voltar ao painel' })).toHaveAttribute('href', '/pt/admin/');

  // It lives on the dashboard, folded: the head says it is off and holds the switch.
  await page.goto('/pt/admin/');
  const toggle = page.locator('#security-mfa-switch');
  const accordion = page.locator('#security-mfa-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(accordion).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.mfa-accordion-chip')).toHaveText('Desligada');
  await expect(page.locator('#security-mfa-help')).not.toBeVisible();
  // Opening the accordion explains it.
  await accordion.click();
  await expect(accordion).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#security-mfa-help')).toBeVisible();
  await expect(page.locator('#security-mfa-state')).toHaveText('Desligada. O painel abre só com a senha.');
  await expect(page.locator('#security-mfa-help')).toContainText('código de 6 dígitos');
  await accordion.click();
  await expect(page.locator('#security-mfa-help')).not.toBeVisible();
  // Not locked and not "loading": a plain pointer.
  await expect(toggle).toBeEnabled();
  expect(await toggle.evaluate((element) => getComputedStyle(element).cursor)).toBe('pointer');

  // Without a confirmed authenticator, the switch first spins while the QR code and key are
  // made, the accordion still folded; it unfolds on the setup only once they are there.
  await toggle.click();
  const setup = page.locator('#security-mfa-setup');
  await expect(toggle).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.mfa-accordion-chip')).toHaveText('Gerando código…');
  await expect(accordion).toHaveAttribute('aria-expanded', 'false');
  await expect(setup.getByRole('img', { name: /QR code/ })).not.toBeVisible();
  await expect(setup).toBeVisible();
  await expect(accordion).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).not.toHaveAttribute('aria-busy', 'true');
  await expect(setup.getByRole('img', { name: /QR code/ })).toBeVisible();
  await expect(setup.getByLabel('Código de 6 dígitos')).toBeFocused();
  await expect(page.locator('.mfa-accordion-chip')).toHaveText('Falta o código');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  // The switch shows "on" at once, waiting for the code.
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#security-mfa-state')).toHaveText('Quase ligada: confirme o código do app abaixo para concluir.');
  await expect(setup.getByRole('img', { name: /QR code/ })).toBeVisible();
  // One background: the setup is not a second box inside the accordion.
  expect(await setup.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await setup.evaluate((element) => getComputedStyle(element).borderLeftStyle)).toBe('none');
  await expect(setup.locator('.mfa-secret code')).toHaveText('ISOL ATED SECR ET23');
  await page.locator('.security-mfa').screenshot({ path: 'test-results/security-mfa-setup.png', animations: 'disabled' });
  await setup.getByRole('button', { name: 'Agora não', exact: true }).click();
  await expect(setup).toHaveCount(0);
  await expect(accordion).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#security-mfa-state')).toHaveText('Desligada. O painel abre só com a senha.');
  await toggle.click();
  await expect(setup).toBeVisible();
  const code = setup.getByLabel('Código de 6 dígitos');
  await code.fill('000000');
  await setup.getByRole('button', { name: 'Confirmar' }).click();
  await expect(setup.locator('#mfa-error')).toContainText('Esse código não funcionou');
  // Still waiting: nothing was turned on in the database.
  await expect(page.locator('#security-mfa-state')).toContainText('Quase ligada');
  // The right code turns the requirement on at once.
  await code.fill('123456');
  await setup.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.locator('#security-mfa-state')).toHaveText('Ligada. Todo administrador precisa do código do app para abrir o painel.');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(setup).toHaveCount(0);
  await expect(page.locator('.mfa-accordion-chip')).toHaveText('Ligada');
  await page.screenshot({ path: 'test-results/security-mfa-on.png' });
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  // The Security tab keeps only the logs.
  await page.goto('/pt/admin/?tab=security');
  await expect(page.locator('#security .security-table').first()).toBeVisible();
  await expect(page.locator('#security #security-mfa-switch')).toHaveCount(0);
});

test('at the second factor the switch turns the requirement off and on with one click', async ({ page, context }) => {
  await signIn(context, ADMIN, 'aal2');
  await page.goto('/pt/admin-verify/');
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
  const toggle = page.locator('#security-mfa-switch');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.security-mfa')).toContainText('Seu autenticador foi confirmado nesta sessão');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#security-mfa-setup')).toHaveCount(0);
  await expect(page.locator('#security-mfa-state')).toHaveText('Ligada. Todo administrador precisa do código do app para abrir o painel.');
});

test('once required, the first factor alone opens no admin page and the step is no longer optional', async ({ page, context }) => {
  await signIn(context, ADMIN, 'aal1');
  for (const path of ['/pt/admin/', '/pt/admin/?tab=orders', '/pt/admin/orders/', '/pt/admin/messages/', '/pt/admin/?tab=security']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/pt\/admin-verify\/$/);
    await expect(page.locator('#product-new, .orders-table, .inbox-table, .security-table')).toHaveCount(0);
  }
  await expect(page.locator('.mfa-optional')).toHaveCount(0);
  // The authenticator set up earlier is asked for, with no new QR code.
  await expect(page.getByRole('img', { name: /QR code/ })).toHaveCount(0);
  await page.getByLabel('Código de 6 dígitos').fill('123456');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
  await expect(page.locator('#product-new')).toBeVisible();
});

test('the requirement can be switched off again, which lets the first factor in', async ({ page, context }) => {
  await signIn(context, ADMIN, 'aal2');
  await page.goto('/pt/admin/');
  await page.locator('#security-mfa-switch').click();
  await expect(page.locator('#security-mfa-switch')).toHaveAttribute('aria-checked', 'false');
  await signIn(context, ADMIN, 'aal1');
  await page.goto('/pt/admin/');
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
});

test('the verification page and the switch are only for administrators', async ({ page, context, request }) => {
  await signIn(context, CUSTOMER, 'aal2');
  for (const path of ['/pt/admin-verify/', '/pt/admin/', '/pt/admin/security/']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/pt\/$/);
  }
  // Straight to the backend: the setting cannot be written by a customer or a visitor.
  const refused = await request.post('http://127.0.0.1:4312/rest/v1/rpc/set_admin_mfa_required', { data: { p_on: true } });
  expect(refused.status()).toBe(403);
});
