import 'server-only';
import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { createClient } from '@/lib/supabase/server';

// Failed sign-in throttling (see supabase/migrations/20261212_login_limits.sql). Only salted
// hashes leave this file: the e-mail and the network address are never stored.
const salt = () => process.env.CONTACT_HASH_SALT || 'imaginne-lab-contact';
const hash = (...parts: string[]) => createHash('sha256').update([salt(), ...parts].join('\n')).digest('hex');
const token = () => process.env.CONTACT_SUBMIT_TOKEN ? { p_token: process.env.CONTACT_SUBMIT_TOKEN } : {};

export type LoginKey = { pair: string; ip: string };

export async function loginKey(email: string): Promise<LoginKey> {
  const list = await headers();
  // On Vercel both headers carry the visitor's address and cannot be set by the visitor.
  const address = list.get('x-real-ip') ?? list.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  return { pair: hash('login', email.trim().toLowerCase(), address), ip: hash('login-ip', address) };
}

// When the counter cannot be read, sign-in still works: the auth server keeps its own limits.
export async function loginAllowed(key: LoginKey): Promise<boolean> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('login_allowed', { p_pair: key.pair, p_ip: key.ip, ...token() });
    return error ? true : data !== false;
  } catch { return true; }
}

export async function noteLoginFailure(key: LoginKey): Promise<void> {
  try { const supabase = await createClient(); await supabase.rpc('note_login_failure', { p_pair: key.pair, p_ip: key.ip, ...token() }); } catch { /* best effort */ }
}

export async function clearLoginFailures(key: LoginKey): Promise<void> {
  try { const supabase = await createClient(); await supabase.rpc('clear_login_failures', { p_pair: key.pair, ...token() }); } catch { /* best effort */ }
}
