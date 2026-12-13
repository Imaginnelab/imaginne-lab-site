import { z } from '@/lib/zod';
import { newShippingAddressSchema, type ShippingAddress } from '@/lib/shipping/schema';

// The most addresses one account keeps; the database enforces the same limit.
export const MAX_SAVED_ADDRESSES = 10;
export const savedAddressIdSchema = z.string().uuid();
export const saveAddressSchema = z.object({
  // Absent for a new address; the address being changed otherwise.
  id: savedAddressIdSchema.optional(),
  address: newShippingAddressSchema,
}).strict();

export type SavedAddress = ShippingAddress & { id: string };
export type SavedAddressError = 'invalid' | 'signIn' | 'limit' | 'notFound' | 'unavailable';
export type SaveAddressResult = { ok: true; address: SavedAddress; addresses: SavedAddress[] } | { ok: false; error: SavedAddressError };
export type DeleteAddressResult = { ok: true; addresses: SavedAddress[] } | { ok: false; error: SavedAddressError };

export const SAVED_ADDRESS_COLUMNS = 'id,name,line1,line2,city,province,postal_code';
type Row = { id: unknown; name: unknown; line1: unknown; line2: unknown; city: unknown; province: unknown; postal_code: unknown };

// A row read back from the database, checked again before it reaches a page: one that no
// longer passes the checkout rules is left out instead of breaking the list.
export function savedAddressFromRow(row: Row): SavedAddress | null {
  const id = savedAddressIdSchema.safeParse(row.id);
  const address = newShippingAddressSchema.safeParse({ name: row.name, line1: row.line1, line2: row.line2 ?? '',
    city: row.city, province: row.province, postalCode: row.postal_code });
  return id.success && address.success ? { id: id.data, ...address.data } : null;
}
export function savedAddressesFromRows(rows: Row[] | null): SavedAddress[] {
  return (rows ?? []).map(savedAddressFromRow).filter((address): address is SavedAddress => !!address).slice(0, MAX_SAVED_ADDRESSES);
}
