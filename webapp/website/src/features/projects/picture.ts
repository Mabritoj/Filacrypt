import { LIMITS } from '../../utils/limits';

/** The longest side, largest first: the first one that fits what may be saved is used. */
const SIZES = [320, 240, 160];

/** A picture made small enough to save, or nothing when the browser can't read it. A picture is never worth an error. */
export async function shrinkPicture(picture: Blob): Promise<string | undefined> {
  try {
    const bitmap = await createImageBitmap(picture);
    for (const size of SIZES) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      // Safari can't write WebP and answers with a PNG, which keeps what's see-through but is larger.
      const url = canvas.toDataURL('image/webp', 0.8);
      if (url.length <= LIMITS.picture) return url;
    }
  } catch {
    // Not a picture this browser knows.
  }
  return undefined;
}
