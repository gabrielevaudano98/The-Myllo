/** Pure helpers deciding how a photo must be handed to jsPDF (#117). */
export type DetectedImageFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'unknown';

export interface PdfImagePlan {
  detected: DetectedImageFormat;
  /** jsPDF format string when the data can be embedded as is. */
  pdfFormat: 'JPEG' | 'PNG' | null;
  /** Re-encode through canvas before embedding. */
  convert: boolean;
  /** Canvas target when converting: PNG keeps transparency, JPEG is flattened on white. */
  target: 'JPEG' | 'PNG';
  /** Flatten transparency onto a white background (JPEG target only). */
  flattenWhite: boolean;
  orientation: number;
}

export interface SkippedPdfImage { index: number; caption: string; reason: string; }

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

export function detectImageFormat(bytes: Uint8Array): DetectedImageFormat {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'png';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'webp';
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    // compatible brands list
    const end = Math.min(bytes.length, 32);
    if (ascii(bytes, 8, end).includes('avif')) return 'avif';
  }
  return 'unknown';
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  try {
    if (match[2]) {
      const bin = atob(match[3].slice(0, 200000));
      return Uint8Array.from(bin, c => c.charCodeAt(0));
    }
    return new TextEncoder().encode(decodeURIComponent(match[3]));
  } catch { return null; }
}

export function dataUrlMime(dataUrl: string): string {
  return /^data:([^;,]*)/.exec(dataUrl)?.[1]?.toLowerCase() ?? '';
}

/** EXIF orientation (1-8) of a JPEG, 1 when absent. */
export function jpegOrientation(bytes: Uint8Array): number {
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xe1 && ascii(bytes, i + 4, i + 8) === 'Exif') {
      const t = i + 10;
      const little = bytes[t] === 0x49;
      const u16 = (o: number) => little ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1];
      const u32 = (o: number) => little
        ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0
        : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
      const ifd = t + u32(t + 4);
      const count = u16(ifd);
      for (let n = 0; n < count; n++) {
        const entry = ifd + 2 + n * 12;
        if (u16(entry) === 0x0112) { const v = u16(entry + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    if (marker === 0xda) break;
    i += 2 + len;
  }
  return 1;
}

/** Decide what to do with a photo; the real bytes win over the declared mime type. */
export function planPdfImage(dataUrl: string): PdfImagePlan {
  const bytes = dataUrlToBytes(dataUrl);
  let detected: DetectedImageFormat = bytes ? detectImageFormat(bytes) : 'unknown';
  if (detected === 'unknown') {
    const mime = dataUrlMime(dataUrl);
    // Only trust the mime when the bytes could not be read at all.
    if (!bytes) detected = mime === 'image/jpeg' ? 'jpeg' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/avif' ? 'avif' : 'unknown';
  }
  const orientation = detected === 'jpeg' && bytes ? jpegOrientation(bytes) : 1;
  const native = detected === 'jpeg' ? 'JPEG' : detected === 'png' ? 'PNG' : null;
  const rotated = orientation !== 1;
  const convert = native === null || rotated;
  const target = detected === 'png' ? 'PNG' : detected === 'jpeg' ? 'JPEG' : detected === 'webp' || detected === 'avif' ? 'JPEG' : 'JPEG';
  return { detected, pdfFormat: convert ? null : native, convert, target, flattenWhite: target === 'JPEG', orientation };
}
