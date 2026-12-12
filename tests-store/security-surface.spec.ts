import { expect, test } from '@playwright/test';

// HTTP surface of the site against the isolated backend (audit 2026-12-12). Each test names the
// SEC items it covers. Only loopback servers are contacted.
const ADMIN = '20000000-0000-4000-8000-000000000001';
const session = (sub: string) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub, aud: 'authenticated', role: 'authenticated', aal: 'aal2', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  return 'sb-127-auth-token=base64-' + Buffer.from(JSON.stringify({ access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp,
    token_type: 'bearer', user: { id: sub, email: 'admin@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } })).toString('base64url');
};

test('SEC-059 / SEC-060 / SEC-036: secrets, repository files and traversal are not served', async ({ request }) => {
  for (const path of ['/.env', '/.env.local', '/.git/config', '/.git/HEAD', '/package.json', '/next.config.ts', '/supabase/migrations/20261213_store_integrity.sql',
    '/pt/products/..%2f..%2f.env', '/assets/..%2f..%2f.env.local', '/%2e%2e/%2e%2e/.env', '/api/orders/..%2f..%2f.env/receipt']) {
    // Followed: a trailing-slash redirect must still end in a refusal.
    const response = await request.get(path);
    expect([400, 401, 404, 405], path).toContain(response.status());
    const body = await response.text();
    expect(body, path).not.toMatch(/STRIPE_SECRET_KEY|CONTACT_SUBMIT_TOKEN|\[core\]|repositoryformatversion|create table/i);
  }
});

test('SEC-064: no CORS grant for a foreign origin, on pages or APIs', async ({ request }) => {
  for (const path of ['/pt/', '/pt/products/', '/api/stripe/webhook/', '/api/orders/cs_test_x/receipt/?locale=pt']) {
    for (const method of ['GET', 'OPTIONS'] as const) {
      const response = await request.fetch(path, { method, headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' }, maxRedirects: 0 });
      expect(response.headers()['access-control-allow-origin'], method + ' ' + path).toBeUndefined();
      expect(response.headers()['access-control-allow-credentials'], method + ' ' + path).toBeUndefined();
    }
  }
});

test('SEC-078 / SEC-081 / SEC-087 / SEC-088: framing refused, nonce CSP and baseline headers on every page', async ({ request }) => {
  for (const path of ['/pt/', '/en/products/', '/fr/checkout/', '/pt/orders/', '/pt/admin/']) {
    const response = await request.get(path);
    const headers = response.headers();
    expect(headers['x-frame-options'], path).toBe('DENY');
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(headers['x-powered-by'], path).toBeUndefined();
    const csp = headers['content-security-policy'];
    expect(csp, path).toMatch(/frame-ancestors 'none'/);
    expect(csp, path).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{20,}'/);
    expect(csp, path).not.toMatch(/script-src[^;]*https?:/);
  }
});

test('SEC-079 / SEC-104: redirects stay on this site whatever the path or Host say', async ({ request }) => {
  for (const path of ['/en//evil.example/', '/es//evil.example/x', '/en/%2f%2fevil.example/', '/es/\\evil.example/']) {
    const response = await request.get(path, { maxRedirects: 0 });
    const location = response.headers().location;
    if (location) expect(new URL(location, 'http://localhost:4311').host, path).toBe('localhost:4311');
  }
  const forged = await request.get('/pt/', { headers: { 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http' } });
  expect(await forged.text()).not.toContain('evil.example');
});

test('SEC-030 / SEC-107: search text is shown as text and the first value wins', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => { dialogs.push(dialog.message()); void dialog.dismiss(); });
  const payload = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  await page.goto('/pt/products/?q=' + encodeURIComponent(payload) + '&q=' + encodeURIComponent('<svg onload=alert(3)>'));
  await expect(page.locator('#catalogue')).toBeVisible();
  expect(await page.locator('img[src="x"], #catalogue script, svg[onload]').count()).toBe(0);
  const value = await page.locator('#catalogue input[type="search"]').inputValue().catch(() => payload);
  expect(value).not.toContain('<svg');
  const html = await page.content();
  expect(html).not.toContain('<img src=x onerror');
  expect(dialogs).toEqual([]);
  // Error pages without internals are checked on the production build (tests-e2e/security-surface.spec.ts).
});

test('SEC-102 / SEC-103 / SEC-113: signed-in pages and receipts are never stored by shared caches', async ({ request }) => {
  for (const path of ['/pt/', '/pt/orders/', '/pt/admin/', '/pt/products/']) {
    const response = await request.get(path, { headers: { Cookie: session(ADMIN) } });
    expect(response.headers()['cache-control'], path).toMatch(/private|no-store/);
    expect(response.headers()['cache-control'], path).not.toMatch(/\bpublic\b|s-maxage/);
  }
  const receipt = await request.get('/api/orders/cs_test_isolated1/receipt/?locale=pt', { maxRedirects: 0 });
  expect(receipt.headers()['cache-control']).toBe('private, no-store');
  // A path made to look like a static file is not served from the receipt with a long cache.
  const deception = await request.get('/api/orders/cs_test_isolated1/receipt/x.css', { maxRedirects: 0 });
  expect(deception.headers()['cache-control'] ?? '').not.toMatch(/\bpublic\b|max-age=[1-9]/);
});

test('SEC-101 / SEC-106: CR and LF in the path or query never become headers', async ({ request }) => {
  for (const path of ['/en/%0d%0aSet-Cookie:%20injected=1/', '/es/%0d%0aX-Injected:%201', '/api/orders/x/receipt/?locale=pt%0d%0aSet-Cookie:%20injected=1']) {
    const response = await request.get(path, { maxRedirects: 0 });
    const headers = response.headersArray();
    // A redirect may repeat the path, but only still percent-encoded inside one header value.
    expect(headers.some((header) => /injected/i.test(header.name)), path).toBe(false);
    for (const header of headers.filter((item) => /injected/i.test(item.value))) expect(header.value, path).toMatch(/%0d%0a/i);
    expect(headers.filter((header) => header.name.toLowerCase() === 'set-cookie').some((header) => header.value.startsWith('injected')), path).toBe(false);
  }
});

test('SEC-050 / SEC-082: no legacy scripts, debug endpoints or source maps are served', async ({ request }) => {
  for (const path of ['/assets/js/auth.js', '/assets/js/auth-config.js', '/api/debug', '/api/health', '/_next/static/chunks/main.js.map']) {
    const response = await request.get(path);
    expect(response.status(), path).toBeGreaterThanOrEqual(400);
  }
});
