import { expect, test } from 'vitest';
import { contentSecurityPolicy, createNonce } from './csp';

test('nonces are random, base64 and 128 bits', () => {
  const values = new Set(Array.from({ length: 50 }, createNonce));
  expect(values.size).toBe(50);
  for (const value of values) expect(atob(value)).toHaveLength(16);
});

test('production policy allows only this site, the nonce and Supabase', () => {
  const policy = contentSecurityPolicy('abc', 'https://xdinubduvlxattlpjrvu.supabase.co/');
  expect(policy).toContain("script-src 'self' 'nonce-abc' 'wasm-unsafe-eval';");
  expect(policy).not.toContain("'unsafe-eval'");
  expect(policy).toContain("connect-src 'self' blob: data: https://xdinubduvlxattlpjrvu.supabase.co;");
  expect(policy).toContain('upgrade-insecure-requests');
  expect(policy).not.toMatch(/\*|https:(\s|;|$)/);
});

test('development adds only what React and hot reload need', () => {
  const policy = contentSecurityPolicy('abc', 'http://127.0.0.1:4312', true);
  expect(policy).toContain("'unsafe-eval'");
  expect(policy).toContain('ws:');
  expect(policy).not.toContain('upgrade-insecure-requests');
});

test('eval is opt-in for the admin only', () => {
  expect(contentSecurityPolicy('abc', 'https://x.supabase.co', false, true)).toContain("'nonce-abc' 'wasm-unsafe-eval' 'unsafe-eval';");
  expect(contentSecurityPolicy('abc', 'https://x.supabase.co', false, false)).not.toContain("'unsafe-eval'");
});
