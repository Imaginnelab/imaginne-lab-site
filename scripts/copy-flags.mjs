// Copies the 3:2 flag of every country the phone field lists from country-flag-icons (MIT) to
// public/flags, where the browser loads only the one in use. Run again after updating either
// package: node scripts/copy-flags.mjs
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { getCountries } from 'libphonenumber-js';

const from = new URL('../node_modules/country-flag-icons/3x2/', import.meta.url);
const to = new URL('../public/flags/', import.meta.url);
const available = new Set((await readdir(from)).filter((name) => /^[A-Z]{2}\.svg$/.test(name)));
await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });
const missing = [];
for (const code of getCountries()) {
  if (available.has(code + '.svg')) await copyFile(new URL(code + '.svg', from), new URL(code + '.svg', to));
  else missing.push(code);
}
await copyFile(new URL('../node_modules/country-flag-icons/LICENSE', import.meta.url), new URL('LICENSE', to));
console.log(`Copied ${getCountries().length - missing.length} flags.` + (missing.length ? ' Without a flag: ' + missing.join(', ') : ''));
