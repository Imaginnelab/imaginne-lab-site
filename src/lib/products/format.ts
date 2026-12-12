// Shared, DOM-free helpers for store products (used by the admin, the carousel and the catalogue).
import { specificationFields } from './specifications';
// Inputs come from the database and from what people type, so they are read defensively:
// most parameters are `unknown` on purpose and anything unexpected yields a safe empty value.

// The store sells in Canadian dollars only; the amount is never converted per language.
export const CURRENCY = 'CAD';

const LOCALES: Record<string, string> = { pt: 'pt-BR', en: 'en-CA', fr: 'fr-CA' };
const LANGS = Object.keys(LOCALES);
const BUCKET_PATH = '/storage/v1/object/public/product-images/';
const MODEL_BUCKET_PATH = '/storage/v1/object/public/product-models/';
// A cover plus up to five extra photos.
export const MAX_PHOTOS = 6;

const field = (value: unknown, key: string): unknown =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
const localeOf = (lang: unknown): string => (typeof lang === 'string' && LOCALES[lang]) || LOCALES.en;

// Cards show a complete introductory sentence; details retain the full description.
export function productSummary(description: string, lang: string): string {
  const text = description.trim();
  const sentences = new Intl.Segmenter(localeOf(lang), { granularity: 'sentence' });
  return sentences.segment(text)[Symbol.iterator]().next().value?.segment.trim() ?? '';
}

// Price of a product in cents, or null when it is "on request".
export function priceCents(product: unknown): number | null {
  const cents = field(product, 'price_cad_cents');
  return typeof cents === 'number' && Number.isInteger(cents) ? cents : null;
}

// "CA$ 49,90" (pt), "$49.90 CAD" (en), "49,90 $ CAD" (fr). Always names the currency: a bare "$"
// would read as the visitor's own dollar. Empty string when there is no price.
export function formatPrice(cents: unknown, lang?: unknown): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return '';
  const text = new Intl.NumberFormat(localeOf(lang), {
    style: 'currency', currency: CURRENCY, currencyDisplay: 'symbol',
  }).format(cents / 100);
  return text.includes('CA') ? text : `${text} ${CURRENCY}`;
}

// Reads what a person types as a price and returns integer cents.
// '' -> null (no price); anything that is not a plain non-negative amount -> NaN.
// Accepts "49,90", "49.90", "1.234,56", "1,234.56", "1 234,56", with an optional $, CA$ or CAD.
export function parsePrice(text: unknown): number | null {
  if (text === null || text === undefined) return null;
  let value = String(text).replace(/[\s  ]/g, '');
  if (value === '') return null;
  value = value.replace(/^(?:CA\$|CAD|\$)/i, '').replace(/(?:CA\$|CAD|\$)$/i, '');
  if (!/^\d[\d.,]*$/.test(value)) return NaN;

  const lastDot = value.lastIndexOf('.');
  const lastComma = value.lastIndexOf(',');
  let whole = value;
  let fraction = '';
  if (lastDot !== -1 && lastComma !== -1) {
    // Both present: the last one is the decimal mark, the other groups thousands.
    const decimalAt = Math.max(lastDot, lastComma);
    const group = lastDot > lastComma ? ',' : '.';
    whole = value.slice(0, decimalAt);
    fraction = value.slice(decimalAt + 1);
    if (fraction.includes(group) || !isGrouped(whole, group)) return NaN;
    whole = whole.split(group).join('');
  } else if (lastDot !== -1 || lastComma !== -1) {
    const mark = lastDot !== -1 ? '.' : ',';
    const parts = value.split(mark);
    if (parts.length === 2 && parts[1].length <= 2) {
      // "49,9" / "49.90": a decimal mark.
      [whole, fraction] = parts;
    } else if (isGrouped(value, mark)) {
      // "1.234" / "1,234,567": thousands only.
      whole = parts.join('');
    } else {
      return NaN;
    }
  }
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) return NaN;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : NaN;
}

function isGrouped(digits: string, mark: string): boolean {
  const groups = digits.split(mark);
  return /^\d{1,3}$/.test(groups[0]) && groups.slice(1).every((group) => /^\d{3}$/.test(group));
}

// Name or description in the given language. French falls back to English (the store is in
// Canada, and French text may not be filled in yet); every language finally falls back to Portuguese.
export function localized(product: unknown, name: unknown, lang?: unknown): string {
  if (name !== 'name' && name !== 'description' && !specificationFields.includes(name as (typeof specificationFields)[number])) return '';
  const pick = (code: string): string => {
    const value = field(product, `${name}_${code}`);
    return typeof value === 'string' && value.trim() ? value : '';
  };
  return (typeof lang === 'string' && LANGS.includes(lang) ? pick(lang) : '') || (lang === 'fr' ? pick('en') : '') || pick('pt');
}

// Public URL of a product photo. imagePath is the object path inside the bucket, never a URL.
export function imageUrl(baseUrl: unknown, imagePath: unknown): string {
  return publicUrl(baseUrl, BUCKET_PATH, imagePath);
}

// Public URL of a product's 3D model (GLB) in the product-models bucket. Empty unless the path
// follows the same rule the database enforces, so nothing else is ever handed to the 3D viewer.
export function modelUrl(baseUrl: unknown, modelPath: unknown): string {
  if (typeof modelPath !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,195}\.glb$/.test(modelPath) || modelPath.includes('..')) return '';
  return publicUrl(baseUrl, MODEL_BUCKET_PATH, modelPath);
}

function publicUrl(baseUrl: unknown, bucketPath: string, objectPath: unknown): string {
  if (typeof baseUrl !== 'string' || typeof objectPath !== 'string' || !objectPath) return '';
  const path = objectPath.split('/').map(encodeURIComponent).join('/');
  return `${baseUrl.replace(/\/+$/, '')}${bucketPath}${path}`;
}

// Every photo of a product in display order: the cover (image_path) first, then the extras.
export function imagePaths(product: unknown): string[] {
  const isPath = (value: unknown): value is string => typeof value === 'string' && value !== '';
  const extras = field(product, 'extra_image_paths');
  return [field(product, 'image_path'), ...(Array.isArray(extras) ? extras : [])].filter(isPath).slice(0, MAX_PHOTOS);
}

// "1,2 MB" / "340 KB" in the number style of the language.
export function formatFileSize(bytes: unknown, lang?: unknown): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  const number = (value: number, digits: number) => new Intl.NumberFormat(localeOf(lang), { maximumFractionDigits: digits }).format(value);
  if (bytes < 1024) return `${number(bytes, 0)} B`;
  if (bytes < 1024 * 1024) return `${number(bytes / 1024, 0)} KB`;
  return `${number(bytes / (1024 * 1024), 1)} MB`;
}

// Name for a duplicated product: the original plus a suffix, never longer than the limit.
export function copyName(name: unknown, suffix: unknown, max = 120): string {
  const tail = Array.from(String(suffix ?? '')).slice(0, max);
  const head = Array.from(String(name ?? '').trim()).slice(0, max - tail.length);
  return (head.join('').trimEnd() + tail.join('')).trim();
}

// ---- Paged lists (admin) -------------------------------------------------------------------

// Rows fetched per request by the infinite lists.
export const PAGE_SIZE = 12;

// How many rows to ask for when a list is reloaded from the start: as many whole pages as
// were already on screen, so the person stays where they were after saving or deleting.
export function reloadSize(shown: unknown, pageSize = PAGE_SIZE): number {
  const count = typeof shown === 'number' && Number.isInteger(shown) && shown > 0 ? shown : 0;
  return Math.max(1, Math.ceil(count / pageSize)) * pageSize;
}

// Rows of a new page that are not on screen yet. Pages are read by position, so a row can
// show up twice when something was added or reordered between two requests.
export function freshRows<Row>(current: unknown, incoming: readonly Row[] | unknown): Row[] {
  const known = new Set((Array.isArray(current) ? current : []).map((row) => field(row, 'id')));
  const fresh: Row[] = [];
  for (const row of Array.isArray(incoming) ? (incoming as Row[]) : []) {
    const id = field(row, 'id');
    if (id === undefined || id === null || known.has(id)) continue;
    known.add(id);
    fresh.push(row);
  }
  return fresh;
}

// Number of views of a product; 0 when the column is missing or not a number.
export function viewCount(product: unknown): number {
  const views = Number(field(product, 'view_count'));
  return Number.isFinite(views) && views > 0 ? Math.floor(views) : 0;
}

// ---- Photo optimisation before upload (admin) ---------------------------------------------

// Longest side of a stored product photo. Cards show them at 300-450 px; this leaves room
// for sharp screens without shipping camera-sized files.
export const MAX_PHOTO_SIDE = 1400;

// Size to draw an image at so its longest side is at most `max`, keeping the proportion.
// Smaller images are never enlarged.
export function fitWithin(width: unknown, height: unknown, max: number = MAX_PHOTO_SIDE): { width: number; height: number } {
  const w = Math.floor(Number(width));
  const h = Math.floor(Number(height));
  if (!(w > 0) || !(h > 0) || !(max > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

type Upload = { type?: unknown; size?: unknown } | null | undefined;

// Which file to upload: the re-encoded WebP whenever it really exists and fits the 5 MB limit,
// even when it is not smaller, because re-encoding drops the photo's metadata such as the GPS
// position in EXIF (audit 2026-12-12, SEC-098). Anything else (no WebP support, an error, an
// empty or oversized result) keeps the original, so the optimisation can never stand between the
// administrator and saving a product.
const MAX_OPTIMIZED_BYTES = 5 * 1024 * 1024;
export function chooseUpload(original: Upload, optimized: Upload): 'optimized' | 'original' {
  const size = (file: Upload) => (typeof file?.size === 'number' ? file.size : NaN);
  const ok = !!original && !!optimized && optimized.type === 'image/webp' && size(optimized) > 0 && size(optimized) <= MAX_OPTIMIZED_BYTES;
  return ok ? 'optimized' : 'original';
}
