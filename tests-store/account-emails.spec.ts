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
  // The "check your inbox" screen: its title (focused), the address, the hint, and nothing of the form.
  const title = dialog.getByRole('heading', { level: 2 });
  await expect(title).toHaveText('Confira seu e-mail');
  await expect(title).toBeFocused();
  const sent = dialog.locator('.auth-sent');
  await expect(sent).toContainText('Se houver uma conta com cliente.reset@isolated.test, enviamos um link para criar uma nova senha.');
  await expect(sent.locator('strong')).toHaveText('cliente.reset@isolated.test');
  await expect(sent).toContainText('pasta de spam');
  await expect(dialog.locator('form')).toBeHidden();
  await expect(dialog.locator('.auth-toast')).toBeHidden();
  await page.waitForTimeout(1600);
  await dialog.screenshot({ path: 'test-results/auth-reset-sent.png' });
  // Back at sign-in with the address kept, the password next.
  await sent.getByRole('button', { name: 'Voltar para o login' }).click();
  await expect(title).toHaveText('Entrar');
  await expect(dialog.getByLabel('E-mail', { exact: true })).toHaveValue('cliente.reset@isolated.test');
  await expect(dialog.getByLabel('Senha', { exact: true })).toBeFocused();
  const recoveries = (await (await request.get('http://127.0.0.1:4312/__recoveries')).json()) as { email: string; redirect_to: string }[];
  expect(recoveries.at(-1)).toMatchObject({ email: 'cliente.reset@isolated.test', redirect_to: 'http://localhost:4311/pt/account/password/' });
  // And back to sign-in by hand.
  await dialog.getByRole('button', { name: 'Esqueci minha senha' }).click();
  await dialog.getByRole('button', { name: 'Voltar para o login' }).click();
  await expect(dialog.getByLabel('Senha', { exact: true })).toBeVisible();
});

test('signing up shows the same "check your inbox" screen, and another address can be used', async ({ page, request }) => {
  await page.goto('/pt/');
  await page.locator('header.nav .auth-trigger').click();
  const dialog = page.locator('#auth-dialog');
  await dialog.locator('.auth-switch button').click();
  const email = 'nova.cliente+' + Date.now() + '@isolated.test';
  await dialog.getByLabel('Nome', { exact: true }).fill('Nova Cliente');
  await dialog.getByLabel('E-mail', { exact: true }).fill(email);
  await dialog.getByLabel('Senha', { exact: true }).fill('uma-senha-bem-longa-e-unica-2026');
  await dialog.getByLabel('Confirme a senha', { exact: true }).fill('uma-senha-bem-longa-e-unica-2026');
  await dialog.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('Confira seu e-mail');
  await expect(dialog.locator('.auth-sent')).toContainText('Se o cadastro puder ser concluído, enviamos um link de confirmação para ' + email);
  const signups = (await (await request.get('http://127.0.0.1:4312/__signups')).json()) as { email: string; data: { locale: string } }[];
  expect(signups.at(-1)).toMatchObject({ email, data: { locale: 'pt' } });
  await dialog.getByRole('button', { name: 'Usar outro e-mail' }).click();
  await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('Criar conta');
  await expect(dialog.getByLabel('Nome', { exact: true })).toBeFocused();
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
  // Saved: the card says only that, with the way to the store; nothing of the form is left.
  await page.getByLabel('Confirme a nova senha').fill('uma-senha-nova-longa');
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Senha alterada!');
  await expect(title).toBeFocused();
  await expect(page.locator('.account-card')).toHaveCount(1);
  await expect(page.getByText('Crie uma nova senha')).toHaveCount(0);
  await expect(page.getByText('Escolha uma senha nova', { exact: false })).toHaveCount(0);
  await expect(page.locator('form, input')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ir para a loja' })).toHaveAttribute('href', '/pt/');
  await page.locator('.account-card').screenshot({ path: 'test-results/account-password-done.png' });
});
