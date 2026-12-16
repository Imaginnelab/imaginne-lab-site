import { ATTACHMENT_LIMITS, sniffImage } from '@/lib/contact/attachments';
import { fitWithin } from '@/lib/products/format';

// Redraws a photo in the browser: smaller (longest side up to 2000 px), as WebP (JPEG where the
// browser cannot write WebP), with the orientation applied and without the camera's metadata
// (location, device). Anything the browser cannot open as an image is refused with null.
export async function prepareAttachment(file: File): Promise<Blob | null> {
  if (file.size <= 0 || file.size > ATTACHMENT_LIMITS.sourceBytes) return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    for (const [side, quality] of [[ATTACHMENT_LIMITS.side, 0.82], [1600, 0.74], [1200, 0.68]] as const) {
      const blob = await draw(bitmap, side, quality);
      if (blob && blob.size <= ATTACHMENT_LIMITS.bytes) return blob;
    }
    return null;
  } catch { return null; }
  finally { bitmap?.close(); }
}

async function draw(bitmap: ImageBitmap, side: number, quality: number): Promise<Blob | null> {
  const size = fitWithin(bitmap.width, bitmap.height, side);
  if (!size.width) return null;
  const canvas = document.createElement('canvas');
  try {
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    // A white page under transparent PNGs, as JPEG has no transparency.
    context.fillStyle = '#fff'; context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const encode = (type: string, q: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));
    let blob = await encode('image/webp', quality);
    if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg', quality + 0.04);
    if (!blob) return null;
    // Same check the server makes, so a refusal shows up before sending.
    return sniffImage(new Uint8Array(await blob.slice(0, 16).arrayBuffer())) ? blob : null;
  } finally { canvas.width = 0; canvas.height = 0; }
}
