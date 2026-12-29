import { sniffImage } from '@/lib/contact/attachments';
import { fitWithin } from '@/lib/products/format';
import { ORDER_PHOTO_LIMITS } from '@/lib/checkout/order-photos';

export type PreparedOrderPhoto = { blob: Blob; width: number; height: number };

// Redraws a buyer's photo in the browser for printing: orientation applied, camera metadata
// (location, device) dropped, JPEG at high quality, as large as fits in one request. The
// original size is kept to warn about photos too small to print sharply. Anything the browser
// cannot open as an image (a renamed file, a format it cannot read) is refused with null.
export async function prepareOrderPhoto(file: File): Promise<PreparedOrderPhoto | null> {
  if (file.size <= 0 || file.size > ORDER_PHOTO_LIMITS.sourceBytes) return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const { width, height } = bitmap;
    for (const [side, quality] of [[ORDER_PHOTO_LIMITS.side, 0.92], [3600, 0.9], [3000, 0.88], [2400, 0.86]] as const) {
      const blob = await draw(bitmap, side, quality);
      if (blob && blob.size <= ORDER_PHOTO_LIMITS.bytes) return { blob, width, height };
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
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    // Same check the server makes, so a refusal shows up before sending.
    return blob && sniffImage(new Uint8Array(await blob.slice(0, 16).arrayBuffer())) ? blob : null;
  } finally { canvas.width = 0; canvas.height = 0; }
}
