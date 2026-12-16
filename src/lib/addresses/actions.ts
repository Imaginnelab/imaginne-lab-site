'use server';

import { getCurrentUser, siteOpen } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';
import { listSavedAddresses } from './queries';
import { SAVED_ADDRESS_COLUMNS, saveAddressSchema, savedAddressFromRow, savedAddressIdSchema,
  type DeleteAddressResult, type SaveAddressResult } from './schema';

// Adds an address to the signed-in customer's list, or changes one of theirs. The input is
// validated here with the checkout's rules; RLS decides whose rows may be written, so an id
// of another account simply matches nothing.
export async function saveAddress(input: unknown): Promise<SaveAddressResult> {
  const parsed = saveAddressSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  try {
    if (!(await getCurrentUser())) return { ok: false, error: 'signIn' };
    if (!(await siteOpen())) return { ok: false, error: 'unavailable' };
    const { id, address } = parsed.data;
    const row = { name: address.name, line1: address.line1, line2: address.line2, city: address.city,
      province: address.province, postal_code: address.postalCode };
    const supabase = await createClient();
    const { data, error } = id
      ? await supabase.from('saved_addresses').update(row).eq('id', id).select(SAVED_ADDRESS_COLUMNS).maybeSingle()
      : await supabase.from('saved_addresses').insert(row).select(SAVED_ADDRESS_COLUMNS).single();
    if (error) return { ok: false, error: error.code === '54000' ? 'limit' : 'unavailable' };
    const saved = data ? savedAddressFromRow(data) : null;
    if (!saved) return { ok: false, error: id ? 'notFound' : 'unavailable' };
    return { ok: true, address: saved, addresses: await listSavedAddresses() };
  } catch { return { ok: false, error: 'unavailable' }; }
}

export async function deleteAddress(input: unknown): Promise<DeleteAddressResult> {
  const id = savedAddressIdSchema.safeParse(input);
  if (!id.success) return { ok: false, error: 'invalid' };
  try {
    if (!(await getCurrentUser())) return { ok: false, error: 'signIn' };
    if (!(await siteOpen())) return { ok: false, error: 'unavailable' };
    const supabase = await createClient();
    const { error } = await supabase.from('saved_addresses').delete().eq('id', id.data);
    if (error) return { ok: false, error: 'unavailable' };
    return { ok: true, addresses: await listSavedAddresses() };
  } catch { return { ok: false, error: 'unavailable' }; }
}
