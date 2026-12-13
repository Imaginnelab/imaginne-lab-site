import { expect, test } from 'vitest';
import data from './postal-places.json';
import { cityOfPostalCode, provinceOfPostalCode, type PostalPlaces } from './postal-places';
import { POSTAL_PREFIXES, PROVINCES } from './schema';

const places = data as unknown as PostalPlaces;

test('the first letter gives the province, keeping the chosen one when two share it', () => {
  expect(provinceOfPostalCode('v6b 1a1', 'ON')).toBe('BC');
  expect(provinceOfPostalCode('M5V', 'BC')).toBe('ON');
  expect(provinceOfPostalCode('H2X', 'ON')).toBe('QC');
  expect(provinceOfPostalCode('X0A', 'NU')).toBe('NU');
  expect(provinceOfPostalCode('X1A', 'BC')).toBe('NT');
  for (const value of ['', ' ', 'D1A', 'Z9Z', '9']) expect(provinceOfPostalCode(value, 'BC')).toBeNull();
});

test('known codes give their city, merged boroughs give the city, rural and unknown codes none', () => {
  expect(cityOfPostalCode(places, 'M5V 3L9')).toEqual({ province: 'ON', city: 'Toronto' });
  expect(cityOfPostalCode(places, 'm1b')).toEqual({ province: 'ON', city: 'Toronto' });
  expect(cityOfPostalCode(places, 'H2X 1Y4')).toEqual({ province: 'QC', city: 'Montréal' });
  expect(cityOfPostalCode(places, 'T2P')).toEqual({ province: 'AB', city: 'Calgary' });
  expect(cityOfPostalCode(places, 'V5K0A1')).toEqual({ province: 'BC', city: 'Vancouver' });
  expect(cityOfPostalCode(places, 'K1A 0B1')).toEqual({ province: 'ON', city: 'Ottawa' });
  expect(cityOfPostalCode(places, 'X1A')).toEqual({ province: 'NT', city: 'Yellowknife' });
  // A rural code covers many towns: no guess.
  for (const value of ['T0A', 'X0A 0H0', 'G0A', '', 'M5', '123', 'MMM']) expect(cityOfPostalCode(places, value)).toBeNull();
  expect(cityOfPostalCode(null, 'M5V')).toBeNull();
});

test('every city given belongs to the province of its code and is in that province list', () => {
  const entries = Object.entries(places.postal);
  expect(entries.length).toBeGreaterThan(1000);
  for (const [code, [province, city]] of entries) {
    expect(POSTAL_PREFIXES[province], code).toContain(code[0]);
    expect(code[1], code).not.toBe('0');
    expect(places.cities[province], code).toContain(city);
  }
  for (const province of PROVINCES) expect(places.cities[province]?.length, province).toBeGreaterThan(0);
  // The region of the Laurentides is not the town of that name.
  expect(entries.filter(([, [, city]]) => city === 'Laurentides')).toEqual([]);
});
