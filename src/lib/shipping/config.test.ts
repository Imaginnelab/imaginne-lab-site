import { afterEach, expect, test, vi } from 'vitest';
import { canadaPostSettings } from './config';
afterEach(() => vi.unstubAllEnvs());
test('only an explicit Test app configuration enables Rating, locally and on Vercel', () => {
  for (const [key, value] of Object.entries({ CANADA_POST_ENABLED: 'true', CANADA_POST_APP_TYPE: 'test', VERCEL: '', CANADA_POST_API_KEY: 'isolated', CANADA_POST_API_SECRET: 'isolated', CANADA_POST_ORIGIN_POSTAL_CODE: 'V6B 1A1', CANADA_POST_CUSTOMER_NUMBER: '0000000001', CANADA_POST_CONTRACT_ID: '', CANADA_POST_PADDING_CM: '2', CANADA_POST_PACKAGING_GRAMS: '100' })) vi.stubEnv(key, value);
  expect(canadaPostSettings()).toMatchObject({ origin: 'V6B1A1', paddingCm: 2, packagingGrams: 100 });
  vi.stubEnv('CANADA_POST_APP_TYPE', 'production'); expect(canadaPostSettings()).toBeNull();
  vi.stubEnv('CANADA_POST_APP_TYPE', 'test'); vi.stubEnv('VERCEL', '1'); expect(canadaPostSettings()).toMatchObject({ origin: 'V6B1A1' });
  vi.stubEnv('VERCEL', ''); vi.stubEnv('CANADA_POST_API_SECRET', 'bad\nsecret'); expect(canadaPostSettings()).toBeNull();
  vi.stubEnv('CANADA_POST_API_SECRET', 'isolated'); vi.stubEnv('CANADA_POST_PACKAGING_GRAMS', '-1'); expect(canadaPostSettings()).toBeNull();
});
