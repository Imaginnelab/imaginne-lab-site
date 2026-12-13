import 'server-only';
import { getCurrentUser } from '@/lib/dal';
import { createClient } from '@/lib/supabase/server';
import { MAX_SAVED_ADDRESSES, SAVED_ADDRESS_COLUMNS, savedAddressesFromRows, type SavedAddress } from './schema';

// The signed-in customer's saved addresses, the most recently used or changed first.
// RLS returns only the caller's own rows. Empty when signed out or when they cannot be read.
export async function listSavedAddresses(): Promise<SavedAddress[]> {
  try {
    if (!(await getCurrentUser())) return [];
    const supabase = await createClient();
    const { data, error } = await supabase.from('saved_addresses').select(SAVED_ADDRESS_COLUMNS)
      .order('updated_at', { ascending: false }).order('id', { ascending: true }).limit(MAX_SAVED_ADDRESSES);
    return error ? [] : savedAddressesFromRows(data);
  } catch { return []; }
}
