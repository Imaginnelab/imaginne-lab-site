import { afterEach, beforeEach, expect, test, vi } from 'vitest';
vi.mock('@/lib/checkout/stripe', () => ({ isolatedCheckoutBackend: () => true }));
const settings = { clientId: 'isolated-client', clientSecret: 'isolated-secret', customerNumber: '0000000001', contractId: '', origin: 'V6B1A1', paddingCm: 2, packagingGrams: 100 };
const parcel = { weightKg: .5, lengthCm: 22, widthCm: 21, heightCm: 20 };
const rate = { serviceCode: 'DOM.EP', serviceName: 'Expedited Parcel', priceDetails: { due: 12.95 }, serviceStandard: { expectedTransitTime: 3 } };
const fetcher = vi.fn();
beforeEach(() => { vi.resetModules(); fetcher.mockReset(); vi.stubGlobal('fetch', fetcher); });
afterEach(() => vi.unstubAllGlobals());

test('uses OAuth form credentials, bounded rating requests and a shared cached token', async () => {
  fetcher.mockImplementation(async (url: string) => new Response(JSON.stringify(url.endsWith('/token') ? { access_token: 'isolated-token', expires_in: 3600 } : [rate]), { status: 200 }));
  const { getCanadaPostRates } = await import('./canada-post');
  const [a, b] = await Promise.all([getCanadaPostRates(settings, 'K1A0B1', parcel), getCanadaPostRates(settings, 'K1A0B1', parcel)]);
  expect(a).toEqual([{ serviceCode: 'DOM.EP', name: 'Expedited Parcel', amountCents: 1295, transitDays: 3 }]);
  expect(b).toEqual(a);
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/token'))).toHaveLength(1);
  const [url, token] = fetcher.mock.calls[0];
  expect(url).toBe('http://127.0.0.1:4312/canada-post/cpc-api-native-oauth-provider/oauth2/token');
  expect(Object.fromEntries(token.body)).toEqual({ client_id: 'isolated-client', client_secret: 'isolated-secret', scope: 'merchant', grant_type: 'client_credentials' });
  const [, request] = fetcher.mock.calls.find(([url]) => url.endsWith('/prices'))!;
  expect(request).toMatchObject({ cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer isolated-token' } });
  expect(JSON.parse(request.body)).toMatchObject({ customerNumber: '0000000001', quoteType: 'commercial', parcelCharacteristics: { weight: .5 }, destination: { domestic: { postalCode: 'K1A0B1' } } });
  expect(JSON.parse(request.body)).not.toHaveProperty('contractId');
});

test('filters unsupported services, zero or malformed prices, deduplicates and sorts integer cents', async () => {
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'isolated-token', expires_in: 3600 })));
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify([rate, rate, { ...rate, serviceCode: 'DOM.RP', priceDetails: { due: '5.10' } },
    { ...rate, serviceCode: 'INT.XP' }, { ...rate, priceDetails: { due: -10 } }, { ...rate, priceDetails: { due: '1.001' } }, { ...rate, priceDetails: { due: 0 } }])));
  const { getCanadaPostRates } = await import('./canada-post');
  expect((await getCanadaPostRates(settings, 'K1A0B1', parcel)).map((r) => r.amountCents)).toEqual([510, 1295]);
});

test('invalidates unauthorized tokens and refuses oversized or malformed carrier responses', async () => {
  const { getCanadaPostRates } = await import('./canada-post');
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'isolated-token', expires_in: 3600 })));
  fetcher.mockResolvedValueOnce(new Response('{}', { status: 401 }));
  await expect(getCanadaPostRates(settings, 'K1A0B1', parcel)).rejects.toThrow('Canada Post unavailable');
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'new-isolated-token', expires_in: 3600 })));
  fetcher.mockResolvedValueOnce(new Response(' '.repeat(256001)));
  await expect(getCanadaPostRates(settings, 'K1A0B1', parcel)).rejects.toThrow('Invalid carrier response');
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/token'))).toHaveLength(2);
});
