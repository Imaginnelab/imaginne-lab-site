import { Resolver } from 'node:dns/promises';

// Public resolvers: the answer is what the internet sees, not a local cache.
const resolver = new Resolver();
resolver.setServers(['1.1.1.1', '8.8.8.8']);
const resolveTxt = (name) => resolver.resolveTxt(name);

// Read-only checks of the live site (audit 2026-12-12). Only GET, HEAD and OPTIONS requests,
// plus one unsigned POST the webhook must refuse. No sign-in, no writes, no load.
// Usage: node scripts/security/probe-production.mjs [https://www.imaginnelab.com]
const BASE = new URL(process.argv[2] ?? 'https://www.imaginnelab.com').origin;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); };
// Paced on purpose: a burst trips Vercel's automatic mitigation (403 with X-Vercel-Mitigated).
const pause = () => new Promise((resolve) => setTimeout(resolve, 700));
const get = async (path, init = {}) => {
  await pause();
  const response = await fetch(BASE + path, { redirect: 'manual', ...init, headers: { 'User-Agent': 'Mozilla/5.0 (imaginnelab-security-probe)', ...init.headers } });
  if (response.headers.get('x-vercel-mitigated')) throw new Error('Vercel is challenging this address (X-Vercel-Mitigated). Wait a few minutes and run again.');
  return response;
};

const home = await get('/pt/');
const h = home.headers;
check('SEC-065 HTTPS page answers 200', home.status === 200, String(home.status));
check('SEC-065 HSTS of at least one year', /max-age=(\d+)/.test(h.get('strict-transport-security') ?? '') && Number(/max-age=(\d+)/.exec(h.get('strict-transport-security'))[1]) >= 31536000, h.get('strict-transport-security') ?? 'missing');
check('SEC-078 X-Frame-Options DENY', h.get('x-frame-options') === 'DENY');
check('SEC-078 CSP frame-ancestors none', /frame-ancestors 'none'/.test(h.get('content-security-policy') ?? ''));
check('SEC-088 CSP scripts by nonce, no external origins', /script-src 'self' 'nonce-[^']+'/.test(h.get('content-security-policy') ?? '') && !/script-src[^;]*https?:/.test(h.get('content-security-policy') ?? ''));
check('SEC-083 nosniff', h.get('x-content-type-options') === 'nosniff');
check('SEC-063 no X-Powered-By', !h.has('x-powered-by'));

const http = await fetch(BASE.replace('https:', 'http:') + '/pt/', { redirect: 'manual' });
check('SEC-065 HTTP redirects to HTTPS', [301, 308].includes(http.status) && (http.headers.get('location') ?? '').startsWith('https://'), http.status + ' ' + http.headers.get('location'));

for (const path of ['/.env', '/.env.local', '/.git/config', '/.git/HEAD', '/package.json', '/assets/js/auth.js', '/assets/js/auth-config.js']) {
  await pause();
  const response = await fetch(BASE + path, { redirect: 'follow' });
  const body = await response.text();
  check('SEC-059/060/050 not served: ' + path, response.status >= 400 && !/STRIPE_|\[core\]|repositoryformatversion|createClient/.test(body), String(response.status));
}

for (const path of ['/pt/', '/api/orders/cs_test_a1/receipt/?locale=pt', '/api/stripe/webhook/']) {
  const response = await get(path, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  check('SEC-064 no CORS grant: ' + path, !response.headers.has('access-control-allow-origin'), response.headers.get('access-control-allow-origin') ?? '');
}

const receipt = await get('/api/orders/cs_test_a1/receipt/?locale=pt');
check('SEC-042 receipt needs a session (401)', receipt.status === 401, String(receipt.status));
check('SEC-103 receipt never cached', receipt.headers.get('cache-control') === 'private, no-store', receipt.headers.get('cache-control') ?? '');
const webhook = await get('/api/stripe/webhook/', { method: 'POST', body: '{"id":"evt_probe","type":"checkout.session.completed"}', headers: { 'Content-Type': 'application/json' } });
check('SEC-020 unsigned webhook refused (400)', webhook.status === 400, String(webhook.status));

for (const path of ['/en//evil.example/', '/es//evil.example/']) {
  const response = await get(path);
  const location = response.headers.get('location');
  check('SEC-079 redirect stays on site: ' + path, !location || new URL(location, BASE).origin === BASE, location ?? '');
}

const scripts = [...(await home.clone().text()).matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((match) => match[1]).slice(0, 8);
for (const script of scripts) {
  const body = await (await get(script)).text();
  const map = await get(script + '.map');
  check('SEC-082/074 bundle clean: ' + script.slice(-30), !/sourceMappingURL=|sk_(test|live)_|rk_(test|live)_|whsec_|sb_secret_/.test(body) && map.status >= 400, String(map.status));
}

try {
  const root = (await resolveTxt('imaginnelab.com').catch(() => [])).map((parts) => parts.join(''));
  const dmarc = (await resolveTxt('_dmarc.imaginnelab.com').catch(() => [])).map((parts) => parts.join(''));
  check('SEC-135 SPF record', root.some((record) => /^v=spf1 .*[-~]all$/.test(record)), root.join(' | ') || 'none');
  check('SEC-135 DMARC p=reject or quarantine', dmarc.some((record) => /^v=DMARC1;.*p=(reject|quarantine)/.test(record)), dmarc.join(' | ') || 'none');
} catch (error) { check('SEC-135 DNS lookup', false, error.code ?? String(error)); }

for (const result of results) console.log((result.ok ? 'PASS ' : 'FAIL ') + result.name + (result.detail && !result.ok ? '  [' + result.detail + ']' : ''));
const failed = results.filter((result) => !result.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
