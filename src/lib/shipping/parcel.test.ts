import { expect, test } from 'vitest';
import { estimateParcel } from './parcel';
import { shippingAddressSchema, postalCodeSchema } from './schema';
import type { CartProductDTO } from '@/lib/products/types';
const product = { id: 'product', widthCm: 10, heightCm: 20, depthCm: 5, weightGrams: 180 } as CartProductDTO;

test('estimates all quantities and variants with padding and packaging weight', () => {
  const result = estimateParcel([{ id: product.id, quantity: 2 }, { id: product.id, quantity: 1, colorId: 'pink' }], [product], 2, 100);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.parcel.weightKg).toBe(.64);
  expect(result.parcel.lengthCm * result.parcel.widthCm * result.parcel.heightCm).toBeGreaterThan(3 * 10 * 20 * 5);
  expect(result.parcel.lengthCm).toBeGreaterThanOrEqual(result.parcel.widthCm);
});

test('missing measurements, zero weights and oversized carts never become free shipping', () => {
  expect(estimateParcel([{ id: product.id, quantity: 1 }], [{ ...product, widthCm: null }], 2, 100)).toMatchObject({ error: 'missingMeasurements' });
  expect(estimateParcel([{ id: product.id, quantity: 1 }], [{ ...product, weightGrams: 0 }], 2, 100)).toMatchObject({ error: 'missingMeasurements' });
  expect(estimateParcel([{ id: product.id, quantity: 201 }], [product], 2, 100)).toMatchObject({ error: 'parcelTooLarge' });
});

test('normalizes Canadian postal codes and rejects mismatched delivery provinces', () => {
  expect(postalCodeSchema.parse('v6b 1a1')).toBe('V6B1A1');
  expect(postalCodeSchema.safeParse('90210').success).toBe(false);
  const address = { name: 'Test Recipient', line1: '123 Test Street', city: 'Vancouver', province: 'BC', postalCode: 'V6B1A1' };
  expect(shippingAddressSchema.safeParse(address).success).toBe(true);
  expect(shippingAddressSchema.safeParse({ ...address, province: 'ON' }).success).toBe(false);
});
