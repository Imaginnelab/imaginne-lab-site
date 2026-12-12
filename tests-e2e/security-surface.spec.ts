import { expect, test } from '@playwright/test';

// Production build against the real auth server (audit 2026-12-12). Read-only: nothing is
// signed up, written or charged. The project ref is public (it is in every page's bundle).
const PROJECT_REF = 'xdinubduvlxattlpjrvu';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

// A session the attacker made up: any user id, admin-looking claims, aal2, signed with nothing.
function forgedCookie(alg: 'none' | 'HS256', signature: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const sub = '00000000-0000-4000-8000-000000000001';
  const token = [b64({ alg, typ: 'JWT' }), b64({ sub, aud: 'authenticated', role: 'service_role', aal: 'aal2', is_admin: true, exp, iat: exp - 60,
    iss: `https://${PROJECT_REF}.supabase.co/auth/v1` }), signature].join('.');
  const session = { access_token: token, refresh_token: 'forged', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id: sub, email: 'forged@example.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  return { name: `sb-${PROJECT_REF}-auth-token`, value: 'base64-' + b64(session), domain: 'localhost', path: '/', sameSite: 'Lax' as const };
}

test('SEC-006 / SEC-007 / SEC-044: a forged or unsigned session cookie is never accepted', async ({ context, page }) => {
  for (const cookie of [forgedCookie('none', ''), forgedCookie('HS256', 'c2lnbmF0dXJl'), forgedCookie('HS256', 'x'.repeat(43))]) {
    await context.clearCookies();
    await context.addCookies([cookie]);
    for (const path of ['/pt/admin/', '/pt/admin/security/', '/pt/admin-verify/']) {
      await page.goto(path);
      // Treated as a visitor: away from every admin page, with no admin markup sent.
      await expect(page, path).not.toHaveURL(/\/admin/);
      expect(await page.locator('#product-new, .security-table, .mfa-step').count(), path).toBe(0);
    }
    const receipt = await page.request.get('/api/orders/cs_test_a1/receipt/?locale=pt');
    expect(receipt.status()).toBe(401);
  }
});

test('SEC-063 / SEC-125: error pages and refusals carry no internals in production', async ({ page, request }) => {
  for (const path of ['/pt/products/not-a-uuid/', '/pt/orders/cs_test_%00/', '/pt/does-not-exist/', '/fr/checkout/result/?session_id=%27%22%3E']) {
    const response = await page.goto(path);
    expect(response?.status() ?? 0, path).toBeLessThan(500);
    const html = await page.content();
    expect(html, path).not.toMatch(/\bat \w[\w.]* \(|node_modules|webpack-internal|\/src\/|\.tsx?:\d+|stack|ECONN|PGRST|postgres/i);
  }
  for (const path of ['/api/orders/not-a-session/receipt/?locale=pt', '/api/orders/cs_test_a1/receipt/?locale=xx', '/api/stripe/webhook/']) {
    const response = await request.fetch(path, { method: path.includes('webhook') ? 'POST' : 'GET', data: path.includes('webhook') ? '{"id":"evt_x"}' : undefined });
    // 503: this local build has no webhook secret, so the route refuses as unconfigured.
    expect([400, 401, 404, 405, 503], path).toContain(response.status());
    expect(await response.text(), path).not.toMatch(/stack|node_modules|\.ts:\d+|Error:/);
  }
});

test('SEC-082 / SEC-074: production bundles have no source maps and no server secrets', async ({ page, request }) => {
  const scripts: string[] = [];
  page.on('response', (response) => { if (response.url().includes('/_next/static/') && response.url().endsWith('.js')) scripts.push(response.url()); });
  await page.goto('/pt/');
  await page.goto('/pt/products/');
  expect(scripts.length).toBeGreaterThan(0);
  for (const url of scripts) {
    const body = await (await request.get(url)).text();
    expect(body, url).not.toMatch(/sourceMappingURL=/);
    expect(body, url).not.toMatch(/sk_(test|live)_[0-9A-Za-z]{10}|rk_(test|live)_[0-9A-Za-z]{10}|whsec_[0-9A-Za-z]{10}|sb_secret_|service_role"/);
    expect((await request.get(url + '.map')).status(), url + '.map').toBeGreaterThanOrEqual(400);
  }
});
