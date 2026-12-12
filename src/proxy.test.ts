import { expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/proxy', () => ({ refreshSession: async () => {} }));
import { proxy } from './proxy';

const run = (path: string) => proxy(new NextRequest(new URL(path, 'https://www.imaginnelab.com')));

test('retired Spanish addresses redirect permanently to the English page', async () => {
  for (const [from, to] of [['/es/', '/'], ['/es', '/'], ['/es/products/', '/products/'], ['/es/products/abc/', '/products/abc/'], ['/es/orders/?after=x', '/orders/?after=x']]) {
    const response = await run(from);
    expect(response.status, from).toBe(308);
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.pathname + location.search, from).toBe(to);
    expect(location.host).toBe('www.imaginnelab.com');
  }
});

test('English lives at the root, Portuguese and French keep their prefix', async () => {
  expect((await run('/en/products/')).status).toBe(308);
  expect(new URL((await run('/en/products/')).headers.get('location') ?? '').pathname).toBe('/products/');
  for (const path of ['/pt/', '/fr/', '/fr/products/']) {
    const response = await run(path);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('x-middleware-next'), path).toBe('1');
  }
  expect((await run('/products/')).headers.get('x-middleware-rewrite')).toContain('/en/products/');
  // A path that only starts like a language is not one.
  expect((await run('/estudio/')).headers.get('x-middleware-rewrite')).toContain('/en/estudio/');
});

test('every page gets a strict script policy with a fresh nonce, also passed to the page render', async () => {
  const first = await run('/fr/');
  const second = await run('/products/');
  const policy = first.headers.get('content-security-policy') ?? '';
  const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(policy)?.[1];
  expect(nonce).toBeTruthy();
  expect(second.headers.get('content-security-policy')).not.toContain(nonce);
  expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'wasm-unsafe-eval'(;|$)/);
  expect(policy.split('; ').find((part) => part.startsWith('script-src'))).not.toContain('unsafe-inline');
  for (const directive of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"]) expect(policy).toContain(directive);
  // Next.js reads the nonce from the forwarded request header.
  expect(first.headers.get('x-middleware-request-content-security-policy')).toBe(policy);
});

test('only the admin pages may compile code (3D optimiser); the public site may not', async () => {
  const scriptSrc = async (path: string) => ((await run(path)).headers.get('content-security-policy') ?? '').split('; ').find((part) => part.startsWith('script-src')) ?? '';
  for (const path of ['/admin/', '/pt/admin/', '/fr/admin/messages/', '/admin/orders/x/']) expect(await scriptSrc(path), path).toContain("'unsafe-eval'");
  for (const path of ['/', '/pt/', '/products/', '/checkout/', '/orders/', '/administrator/', '/pt/products/admin/']) expect(await scriptSrc(path), path).not.toContain("'unsafe-eval'");
});
