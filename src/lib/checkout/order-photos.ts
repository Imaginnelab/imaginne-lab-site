// Photos a buyer sends for a piece made from them. Shared by the browser (quick feedback) and the
// server (the real check). The browser redraws each photo before sending: orientation applied,
// camera metadata (GPS position, device) dropped, at most ORDER_PHOTO_LIMITS.side pixels on the
// longest side, so one photo fits in one request (Vercel takes up to 4.5 MB). The server trusts
// only the bytes it receives (see uploadOrderPhoto).
export const ORDER_PHOTO_LIMITS = {
  // Per file, after the browser redraws it.
  bytes: 4_000_000,
  // What the browser accepts to read first (a phone photo is often 5-15 MB).
  sourceBytes: 40 * 1024 * 1024,
  // Longest side kept: enough detail for a printed frame.
  side: 4096,
  // A photo smaller than this on its shortest side prints blurry: the buyer is told, not stopped.
  minSide: 1200,
} as const;
export const ORDER_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif';
export type OrderPhotoError = 'signIn' | 'invalid' | 'rateLimited' | 'unavailable';
export type OrderPhotoResult = { ok: true; path: string } | { ok: false; error: OrderPhotoError };
export type OrderPhotoLinks = { ok: true; urls: Record<string, string> } | { ok: false };
