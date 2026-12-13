import { POSTAL_PREFIXES, PROVINCES, type Province } from './schema';

// Where a Canadian postal code is, from GeoNames data (CC BY 4.0, credited beside the city field):
// the province always comes from the first letter; the city only for the codes whose city is known.
// Built by scripts/data/build-postal-places.mjs.
export type PostalPlaces = { cities: Partial<Record<Province, string[]>>; postal: Record<string, [Province, string]> };

// Loaded only when the address form is used, so no page carries it otherwise.
export const loadPostalPlaces = (): Promise<PostalPlaces> => import('./postal-places.json').then((module) => module.default as unknown as PostalPlaces);

// The province of a postal code's first letter. X is shared by the Northwest Territories and
// Nunavut: the one already chosen stays, otherwise the Northwest Territories.
export function provinceOfPostalCode(postalCode: string, current: string): Province | null {
  const letter = postalCode.trim().toUpperCase()[0];
  if (!letter) return null;
  const matches = PROVINCES.filter((province) => POSTAL_PREFIXES[province].includes(letter));
  if (!matches.length) return null;
  return matches.includes(current as Province) ? current as Province : matches[0];
}

// The city of a postal code (its first three characters), when the data knows it.
export function cityOfPostalCode(places: PostalPlaces | null, postalCode: string): { province: Province; city: string } | null {
  const area = postalCode.trim().toUpperCase().replace(/\s/g, '').slice(0, 3);
  const found = places && /^[A-Z]\d[A-Z]$/.test(area) ? places.postal[area] : undefined;
  return found ? { province: found[0], city: found[1] } : null;
}
