import { z } from '@/lib/zod';
import { locales } from '@/i18n/config';
import { cartSchema } from '@/lib/products/input';

export const postalCodeSchema = z.string().trim().max(10).transform((value) => value.toUpperCase().replace(/\s/g, ''))
  .pipe(z.string().regex(/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/));
export const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'] as const;
export type Province = (typeof PROVINCES)[number];
// First letter of the postal codes of each province or territory (Canada Post).
export const POSTAL_PREFIXES: Record<Province, string> = { AB: 'T', BC: 'V', MB: 'R', NB: 'E', NL: 'A', NS: 'B', NT: 'X', NU: 'X', ON: 'KLMNP', PE: 'C', QC: 'GHJ', SK: 'S', YT: 'Y' };
const addressFields = {
  name: z.string().trim().min(2).max(100),
  line1: z.string().trim().min(3).max(150),
  line2: z.string().trim().max(150).default(''),
  city: z.string().trim().min(2).max(100),
  province: z.enum(PROVINCES),
  postalCode: postalCodeSchema,
};
const matchesProvince = (address: { province: Province; postalCode: string }) => POSTAL_PREFIXES[address.province].includes(address.postalCode[0]);
// Reading an address already stored with an order.
export const shippingAddressSchema = z.object(addressFields).strict()
  .refine(matchesProvince, { path: ['postalCode'], message: 'Postal code must match the province' });
// A new address typed at checkout: the street line also needs its civic number (or box/route number).
export const newShippingAddressSchema = z.object({ ...addressFields, line1: addressFields.line1.regex(/\d/) }).strict()
  .refine(matchesProvince, { path: ['postalCode'], message: 'Postal code must match the province' });

export type AddressField = 'name' | 'line1' | 'line2' | 'city' | 'postalCode';
export type AddressProblem = 'name' | 'line1' | 'line2' | 'city' | 'postalFormat' | 'postalProvince';
// What is wrong with each field of a typed address, for the messages beside the fields.
export function addressProblems(address: Record<'name' | 'line1' | 'line2' | 'city' | 'province' | 'postalCode', string>): Partial<Record<AddressField, AddressProblem>> {
  const parsed = newShippingAddressSchema.safeParse(address);
  if (parsed.success) return {};
  const problems: Partial<Record<AddressField, AddressProblem>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (field === 'postalCode') problems.postalCode = postalCodeSchema.safeParse(address.postalCode).success ? 'postalProvince' : 'postalFormat';
    else if (field === 'name' || field === 'line1' || field === 'line2' || field === 'city') problems[field] = field;
  }
  return problems;
}
// A1A 1A1 while typing: capitals, the space in the middle, nothing else.
export function formatPostalCode(value: string) {
  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return compact.length > 3 ? compact.slice(0, 3) + ' ' + compact.slice(3) : compact;
}
export const shippingChoiceSchema = z.object({
  address: newShippingAddressSchema,
  serviceCode: z.enum(['DOM.RP', 'DOM.EP', 'DOM.XP', 'DOM.PC']),
  amountCents: z.number().int().min(1).max(9_999_999),
}).strict();
export const shippingQuoteSchema = z.object({
  locale: z.enum(locales), lines: cartSchema.refine((lines) => lines.length > 0), postalCode: postalCodeSchema,
}).strict();
export type ShippingChoice = z.output<typeof shippingChoiceSchema>;
export type ShippingAddress = z.output<typeof shippingAddressSchema>;
export type Parcel = { lengthCm: number; widthCm: number; heightCm: number; weightKg: number };
export type ShippingRate = { serviceCode: ShippingChoice['serviceCode']; name: string; amountCents: number; transitDays: number | null };
export type ShippingError = 'configuration' | 'signIn' | 'invalidPostalCode' | 'products' | 'missingMeasurements' | 'parcelTooLarge' | 'noServices' | 'providerUnavailable';
export type ShippingQuoteResult = { ok: true; rates: ShippingRate[]; parcel: Parcel } | { ok: false; error: ShippingError };
