import { expect, test } from '@playwright/test';

// The account e-mails' side of the site: asking for a reset link from the sign-in window, and the
// pages the e-mails open. The auth server is the isolated backend: nothing is really sent.
test('"forgot my password" asks for a reset link and answers the same for any address', async ({ page, request }) => {
  await page.goto('/pt/');
  await page.locator('header.nav .auth-trigger').click();
  const dialog = page.locator('#auth-dialog');
  await dialog.getByRole('button', { name: 'Esqueci minha senha' }).click();
  await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('Redefinir senha');
  await expect(dialog.getByLabel('Senha', { exact: true })).toBeHidden();
  await dialog.getByLabel('E-mail', { exact: true }).fill('Cliente.Reset@Isolated.test');
  await dialog.screenshot({ path: 'test-results/auth-forgot.png' });
  await dialog.getByRole('button', { name: 'Enviar link' }).click();
  await expect(dialog.locator('.auth-toast')).toContainText('Se houver uma conta com este e-mail');
  // Back at sign-in with the address kept.
  await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('Entrar');
  await expect(dialog.getByLabel('E-mail', { exact: true })).toHaveValue('cliente.reset@isolated.test');
  const recoveries = (await (await request.get('http://127.0.0.1:4312/__recoveries')).json()) as { email: string; redirect_to: string }[];
  expect(recoveries.at(-1)).toMatchObject({ email: 'cliente.reset@isolated.test', redirect_to: 'http://localhost:4311/pt/account/password/' });
  // And back to sign-in by hand.
  await dialog.getByRole('button', { name: 'Esqueci minha senha' }).click();
  await dialog.getByRole('button', { name: 'Voltar para o login' }).click();
  await expect(dialog.getByLabel('Senha', { exact: true })).toBeVisible();
});

test('the pages the account e-mails open', async ({ page }) => {
  await page.goto('/pt/account/confirmed/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('E-mail confirmado!');
  await expect(page.getByRole('link', { name: 'Ir para a loja' })).toHaveAttribute('href', '/pt/');
  await page.screenshot({ path: 'test-results/account-confirmed.png' });
  await page.goto('/fr/account/confirmed/?invalid=1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lien invalide ou expiré');
  // Without the session the reset link opens, there is no password to change.
  await page.goto('/account/password/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invalid or expired link');
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  expect(await page.locator('meta[name="robots"]').getAttribute('content')).toContain('noindex');
});

test('an e-mail link with a bad token never signs anyone in', async ({ request }) => {
  const response = await request.get('/api/auth/confirm/?token_hash=nope&type=recovery&lang=pt', { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers().location).toMatch(/\/pt\/account\/confirmed\/\?invalid=1$/);
});

test('the new password form, signed in through the reset link', async ({ page, context }) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const userId = '20000000-0000-4000-8000-000000000007';
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: userId, aud: 'authenticated', role: 'authenticated', aal: 'aal1', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id: userId, email: 'customer-7@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  await page.goto('/pt/account/password/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crie uma nova senha');
  await page.getByLabel('Nova senha', { exact: true }).fill('uma-senha-nova-longa');
  await page.getByLabel('Confirme a nova senha').fill('outra-senha-diferente');
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  // The browser stops the mismatch before anything is sent.
  expect(await page.getByLabel('Confirme a nova senha').evaluate((input: HTMLInputElement) => input.validationMessage)).toBe('As senhas não coincidem.');
  await page.screenshot({ path: 'test-results/account-password.png' });
});
