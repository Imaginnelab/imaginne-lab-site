// Photos sent with a contact message. Shared by the browser (quick feedback) and the server
// (the real check). The browser re-encodes every photo before sending (smaller, and without the
// camera's metadata such as GPS position); the server trusts only the bytes it receives.
export const ATTACHMENT_LIMITS = {
  count: 4,
  // Per file, after the browser shrinks it: four fit in one request (Vercel takes up to 4.5 MB).
  // The bucket refuses anything over 2 MB as well.
  bytes: 1_000_000,
  // What the browser accepts to read before shrinking (a phone photo is often 5-12 MB).
  sourceBytes: 30 * 1024 * 1024,
  side: 2000,
} as const;

export const ATTACHMENT_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,image/gif';
export type AttachmentKind = { type: 'image/jpeg' | 'image/png' | 'image/webp'; extension: 'jpg' | 'png' | 'webp' };

// The real format, read from the file's first bytes. The name and the declared type are ignored:
// a script or a page renamed to .jpg is refused here.
export function sniffImage(bytes: Uint8Array): AttachmentKind | null {
  const starts = (signature: number[], offset = 0) => bytes.length >= offset + signature.length
    && signature.every((value, index) => bytes[offset + index] === value);
  if (starts([0xff, 0xd8, 0xff])) return { type: 'image/jpeg', extension: 'jpg' };
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: 'image/png', extension: 'png' };
  // RIFF....WEBP
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return { type: 'image/webp', extension: 'webp' };
  return null;
}

export type CheckedAttachment = AttachmentKind & { bytes: Uint8Array };

// Every entry must be a non-empty file within the limits and really an image; otherwise none is kept.
export async function checkAttachments(entries: unknown[]): Promise<CheckedAttachment[] | null> {
  if (entries.length > ATTACHMENT_LIMITS.count) return null;
  const checked: CheckedAttachment[] = [];
  for (const entry of entries) {
    if (!(entry instanceof Blob) || entry.size < 16 || entry.size > ATTACHMENT_LIMITS.bytes) return null;
    const bytes = new Uint8Array(await entry.arrayBuffer());
    if (bytes.length !== entry.size) return null;
    const kind = sniffImage(bytes);
    if (!kind) return null;
    checked.push({ ...kind, bytes });
  }
  return checked;
}
