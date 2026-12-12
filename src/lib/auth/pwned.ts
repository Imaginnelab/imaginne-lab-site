import 'server-only';
import { createHash } from 'node:crypto';

// Refuses passwords already published in data breaches (audit SEC-002), using the Have I Been
// Pwned range API with k-anonymity: only the first 5 characters of the SHA-1 leave this server,
// and padding hides how many matches came back. The auth server's own breached-password check
// needs a paid plan, so the site does it before sign-up. When the service cannot answer in
// time the check is skipped (fail open): sign-up never depends on a third party being up.
// https://haveibeenpwned.com/API/v3#PwnedPasswords
const RANGE_URL = 'https://api.pwnedpasswords.com/range/';

export async function passwordExposed(password: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const hash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const prefix = hash.slice(0, 5), suffix = hash.slice(5);
  try {
    const response = await fetcher(RANGE_URL + prefix, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'imaginnelab-signup' },
      cache: 'no-store', signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return false;
    const body = await response.text();
    for (const line of body.split('\n')) {
      const [candidate, count] = line.trim().split(':');
      // Padding entries have a count of 0 and are not real breaches.
      if (candidate?.toUpperCase() === suffix && Number(count) > 0) return true;
    }
    return false;
  } catch { return false; }
}
