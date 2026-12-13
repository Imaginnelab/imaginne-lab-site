import { expect, test, type BrowserContext } from '@playwright/test';

// Admin Security page (SEC-139/SEC-140) against the isolated backend: alerts and the activity
// of administrators are shown only to an administrator at the second factor.
async function signIn(context: BrowserContext, id: string, aal: 'aal1' | 'aal2') {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: id, aud: 'authenticated', role: 'authenticated', aal, exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id, email: 'security@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
    domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

test('the dashboard counts recent alerts and the security page lists them and the admin activity', async ({ page, context }) => {
  await signIn(context, '20000000-0000-4000-8000-000000000001', 'aal2');
  await page.goto('/pt/admin/');
  // E-mails that did not go out (here, one over the free plan limit) are announced on top.
  const warning = page.getByRole('alert').filter({ hasText: 'e-mail não foi enviado' });
  await expect(warning).toContainText('1 e-mail não foi enviado nos últimos 7 dias');
  // ...with the day (UTC, as Resend counts its quota) it happened.
  const today = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date());
  await expect(warning).toContainText('Por dia (UTC): ' + today + ' (1)');
  await expect(warning).toContainText('100 e-mails no dia');
  await expect(warning.getByRole('link', { name: 'Ver alertas' })).toHaveAttribute('href', '/pt/admin/?tab=security');
  await warning.screenshot({ path: 'test-results/admin-email-alert.png' });
  // Security is a tab of the dashboard: every alert counted, red while there are recent ones.
  const tab = page.locator('#tab-security');
  await expect(tab).toHaveAttribute('aria-label', 'Segurança, 2 no total · 2 nas últimas 24 horas');
  await expect(tab.locator('.admin-tab-count')).toHaveText('2');
  await expect(tab.locator('.admin-tab-count')).toHaveClass(/is-alert/);
  await tab.click();
  await expect(page).toHaveURL(/\/pt\/admin\/\?tab=security$/);
  await expect(page.locator('#security').getByRole('heading', { level: 2 })).toHaveText('Segurança');
  const alerts = page.getByRole('region', { name: 'Alertas' });
  await expect(alerts.getByRole('row')).toHaveCount(3);
  await expect(alerts).toContainText('Pagamento não confere com o pedido');
  await expect(alerts).toContainText('session_id: cs_test_isolated_mismatch');
  await expect(alerts).toContainText('Login bloqueado após falhas repetidas');
  const audit = page.getByRole('region', { name: 'Atividade dos administradores' });
  await expect(audit).toContainText('Produto editado');
  // Stored text is shown as text, never as markup.
  await expect(audit).toContainText('name: <b>Vaso</b>');
  await expect(audit.locator('b')).toHaveCount(0);
  // Each table shows twenty a page on its own.
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(alerts.getByRole('navigation', { name: 'Paginação' })).toHaveCount(0);
  const pager = audit.getByRole('navigation', { name: 'Paginação' });
  await expect(audit.locator('tbody tr')).toHaveCount(20);
  await expect(pager.locator('.pager-where')).toContainText('Página 1 de 2');
  await pager.getByRole('link', { name: 'Próxima' }).click();
  await expect(page).toHaveURL(/\?tab=security&activity=2#security-activity$/);
  await expect(page.locator('#tab-security')).toHaveAttribute('aria-selected', 'true');
  await expect(audit.locator('tbody tr')).toHaveCount(3);
  await expect(audit).toContainText('ARQUIVO21');
  await expect(alerts.getByRole('row')).toHaveCount(3);
  // A page past the last one lands on the last one.
  await page.goto('/pt/admin/security/?activity=40');
  await expect(page).toHaveURL(/\?tab=security&activity=2$/);
});

// The first factor alone, in both modes of the authenticator setting, is covered in admin-mfa.spec.ts.
test('visitors and customers never see the security page', async ({ page, context }) => {
  for (const path of ['/pt/admin/security/', '/pt/admin/?tab=security']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/pt\/$/);
  }
  await signIn(context, '20000000-0000-4000-8000-000000000002', 'aal2');
  for (const path of ['/pt/admin/security/', '/pt/admin/?tab=security']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/pt\/$/);
  }
  await expect(page.getByText('Pagamento não confere')).toHaveCount(0);
});
