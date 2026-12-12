import { beforeEach, describe, expect, it, vi } from 'vitest';

const ssr = vi.hoisted(() => ({ createServerClient: vi.fn(() => ({ auth: { getClaims: vi.fn(async () => ({})) } })), createBrowserClient: vi.fn(() => ({})) }));
vi.mock('@supabase/ssr', () => ssr);
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: () => undefined }) }));

const options = (mock: typeof ssr.createServerClient | typeof ssr.createBrowserClient) =>
  (mock.mock.calls.at(-1) as unknown as [string, string, { cookieOptions?: { secure?: boolean } }])[2];

describe('every Supabase client sets the session cookie options', () => {
  beforeEach(() => { vi.unstubAllEnvs(); vi.resetModules(); ssr.createServerClient.mockClear(); ssr.createBrowserClient.mockClear(); });

  it('server, proxy and browser clients ask for Secure cookies in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await (await import('./server')).createClient();
    expect(options(ssr.createServerClient).cookieOptions?.secure).toBe(true);
    const request = { cookies: { getAll: () => [], set: () => undefined } };
    await (await import('./proxy')).refreshSession(request as never, { cookies: { set: () => undefined } } as never);
    expect(options(ssr.createServerClient).cookieOptions?.secure).toBe(true);
    (await import('./client')).createClient();
    expect(options(ssr.createBrowserClient).cookieOptions?.secure).toBe(true);
  });

  it('does not demand HTTPS during local development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    await (await import('./server')).createClient();
    expect(options(ssr.createServerClient).cookieOptions?.secure).toBe(false);
  });
});
