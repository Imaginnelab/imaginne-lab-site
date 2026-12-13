// Builds src/lib/shipping/postal-places.json from GeoNames (https://www.geonames.org/, CC BY 4.0):
//   https://download.geonames.org/export/zip/CA.zip            (postal code first parts, "FSA")
//   https://download.geonames.org/export/dump/cities1000.zip   (places with 1000+ people)
// Usage: node scripts/data/build-postal-places.mjs <folder with CA.txt and cities1000.txt>
//
// The city is suggested for a postal code only when GeoNames names it and that name is also a
// municipality of the same province. Rural codes (second character 0) cover many towns and get none.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Pass the folder with CA.txt and cities1000.txt');
const PROVINCE = { '01': 'AB', '02': 'BC', '03': 'MB', '04': 'NB', '05': 'NL', '07': 'NS', '08': 'ON', '09': 'PE', '10': 'QC', '11': 'SK', '12': 'YT', '13': 'NT', '14': 'NU' };
// Sections of a city, not municipalities.
const SECTIONS = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW']);
// GeoNames lists this as the city of some codes, but there it names the region, not the town.
const WRONG = new Set(['QC:Laurentides']);

// Boroughs and former towns merged into a city (Québec 2002, Toronto 1998) and spellings that
// differ between the two GeoNames files: the city the postal address uses instead.
const ALIAS = {
  'QC:Montreal': 'Montréal', 'QC:Saint-Laurent': 'Montréal', 'QC:Plateau Mont-Royal': 'Montréal', 'QC:Ahuntsic': 'Montréal', 'QC:Côte-des-Neiges': 'Montréal',
  'QC:Mercier': 'Montréal', 'QC:Saint-Léonard': 'Montréal', 'QC:Rosemont': 'Montréal', 'QC:Villeray': 'Montréal', 'QC:Anjou': 'Montréal',
  'QC:Petite-Patrie': 'Montréal', 'QC:Notre-Dame-de-Grâce': 'Montréal', 'QC:Verdun': 'Montréal', 'QC:Cartierville': 'Montréal', 'QC:LaSalle': 'Montréal',
  'QC:Lachine': 'Montréal', 'QC:Jean-Talon': 'Montréal', 'QC:Chomedey': 'Laval', 'QC:Auteuil': 'Laval',
  'QC:Beauport': 'Québec', 'QC:Sainte-Foy': 'Québec', 'QC:Loretteville': 'Québec', 'QC:Val-Bélair': 'Québec',
  'QC:Jonquière': 'Saguenay', 'QC:Chicoutimi': 'Saguenay', 'QC:Cap-de-la-Madeleine': 'Trois-Rivières', 'QC:Hull': 'Gatineau', 'QC:Aylmer': 'Gatineau',
  'QC:Saint-Hubert': 'Longueuil', 'QC:Sorel': 'Sorel-Tracy', 'QC:Mount Royal': 'Mont-Royal', 'QC:Dollard-Des-Ormeaux': 'Dollard-des-Ormeaux',
  'ON:Scarborough': 'Toronto', 'ON:North York': 'Toronto', 'ON:East York': 'Toronto', 'ON:York': 'Toronto', 'ON:Etobicoke': 'Toronto',
  'ON:Willowdale': 'Toronto', 'ON:Don Mills': 'Toronto', 'ON:Downsview': 'Toronto', 'ON:Sault Ste.': 'Sault Ste. Marie', 'ON:Woodbridge': 'Vaughan',
  'ON:La Salle': 'LaSalle', 'BC:Langley Township': 'Langley',
};

const rows = (file) => fs.readFileSync(path.join(dir, file), 'utf8').trim().split('\n').map((line) => line.split('\t'));
const places = rows('cities1000.txt').filter((row) => row[8] === 'CA' && !SECTIONS.has(row[7]) && PROVINCE[row[10]])
  .map((row) => ({ name: row[1].trim(), province: PROVINCE[row[10]], people: Number(row[14]) || 0 }));

const cities = {};
for (const place of places.sort((a, b) => b.people - a.people || a.name.localeCompare(b.name))) {
  const list = (cities[place.province] ??= []);
  if (!list.includes(place.name)) list.push(place.name);
}

const postal = {};
for (const row of rows('CA.txt')) {
  const [, code, name, , province, county] = row;
  if (!/^[A-Z]\d[A-Z]$/.test(code) || code[1] === '0') continue;
  const list = cities[province] ?? [];
  const found = [county?.trim(), name?.trim()].map((candidate) => candidate && (ALIAS[province + ':' + candidate] ?? candidate))
    .find((candidate) => candidate && list.includes(candidate) && !WRONG.has(province + ':' + candidate));
  if (found) postal[code] = [province, found];
}

const out = { source: 'GeoNames (https://www.geonames.org/), CC BY 4.0', cities, postal };
fs.writeFileSync(new URL('../../src/lib/shipping/postal-places.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(Object.keys(postal).length, 'postal codes,', Object.values(cities).flat().length, 'cities');
