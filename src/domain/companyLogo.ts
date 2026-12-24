import type { CompanyLogo } from '../../types';

/** Company logo rules (#45): only PNG/JPEG, downsized, small enough to live inside the settings JSON. */
export type { CompanyLogo };
export const LOGO_MAX_WIDTH = 600;
export const LOGO_MAX_HEIGHT = 240;
export const LOGO_MAX_BYTES = 200 * 1024;
/** Guard on the picked file itself, before decoding (a camera photo can be several MB). */
export const LOGO_MAX_SOURCE_BYTES = 12 * 1024 * 1024;
export const LOGO_MIMES = ['image/png', 'image/jpeg'] as const;
/** PDF header box in millimetres. */
export const LOGO_PDF_BOX = { width: 40, height: 16 } as const;

export type LogoErrorCode = 'format' | 'too-large' | 'unreadable';
export const LOGO_ERROR_MESSAGES: Record<LogoErrorCode, string> = {
  format: 'Formato non supportato: usa un’immagine PNG o JPEG.',
  'too-large': 'Immagine troppo pesante: scegline una più piccola (massimo circa 200 KB dopo il ridimensionamento).',
  unreadable: 'Non riesco a leggere l’immagine: il file potrebbe essere danneggiato.',
};
export class LogoError extends Error {
  constructor(readonly code: LogoErrorCode) { super(LOGO_ERROR_MESSAGES[code]); this.name = 'LogoError'; }
}

const DATA_URL = /^data:(image\/png|image\/jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;

/** Decoded size of a base64 payload without decoding it. */
export function base64Bytes(payload: string): number {
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return Math.floor(payload.length * 3 / 4) - padding;
}

const startsWith = (payload: string, bytes: number[]) => {
  const head = payload.slice(0, 16);
  let raw: string;
  try { raw = atob(head.slice(0, head.length - (head.length % 4))); } catch { return false; }
  return bytes.every((byte, index) => raw.charCodeAt(index) === byte);
};

/** Pure check of a stored logo: real PNG/JPEG data URL (no SVG), consistent mime, sane size and dimensions. */
export function isValidLogo(value: unknown): value is CompanyLogo {
  if (!value || typeof value !== 'object') return false;
  const logo = value as Partial<CompanyLogo>;
  if (typeof logo.dataUrl !== 'string' || (logo.mime !== 'image/png' && logo.mime !== 'image/jpeg')) return false;
  const match = DATA_URL.exec(logo.dataUrl);
  if (!match || match[1] !== logo.mime) return false;
  if (base64Bytes(match[2]) > LOGO_MAX_BYTES) return false;
  const dim = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0;
  if (!dim(logo.width) || !dim(logo.height) || logo.width! > LOGO_MAX_WIDTH || logo.height! > LOGO_MAX_HEIGHT) return false;
  return logo.mime === 'image/png' ? startsWith(match[2], [0x89, 0x50, 0x4e, 0x47]) : startsWith(match[2], [0xff, 0xd8, 0xff]);
}

/** Error to show for a stored/edited logo, or undefined when it is absent or valid. */
export function logoError(value: unknown): string | undefined {
  if (value == null) return undefined;
  return isValidLogo(value) ? undefined : 'Il logo salvato non è valido: caricalo di nuovo o rimuovilo.';
}

/** Pre-decoding check on the picked file. */
export function checkLogoSource(file: { type: string; size: number }): LogoErrorCode | null {
  if (!(LOGO_MIMES as readonly string[]).includes(file.type)) return 'format';
  if (file.size > LOGO_MAX_SOURCE_BYTES) return 'too-large';
  return null;
}

/** Largest size that fits the box keeping the aspect ratio; never upscales unless asked. */
export function fitWithin(width: number, height: number, boxWidth: number, boxHeight: number, upscale = false): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(boxWidth / width, boxHeight / height);
  const factor = upscale ? scale : Math.min(1, scale);
  return { width: width * factor, height: height * factor };
}

/** Pixel size stored for a source image: fits 600×240, keeps ratio, rounded to whole pixels (≥1). */
export function logoPixelSize(width: number, height: number, scale = 1): { width: number; height: number } {
  const fit = fitWithin(width, height, LOGO_MAX_WIDTH, LOGO_MAX_HEIGHT);
  return { width: Math.max(1, Math.round(fit.width * scale)), height: Math.max(1, Math.round(fit.height * scale)) };
}

/** Size in millimetres for the PDF header. */
export function logoPdfSize(logo: Pick<CompanyLogo, 'width' | 'height'>, box: { width: number; height: number } = LOGO_PDF_BOX): { width: number; height: number } {
  return fitWithin(logo.width, logo.height, box.width, box.height, true);
}

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new LogoError('unreadable'));
  reader.onerror = () => reject(new LogoError('unreadable'));
  reader.readAsDataURL(file);
});
const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new LogoError('unreadable'));
  image.src = src;
});

/**
 * Browser helper: decode the picked file, downsize to 600×240 (ratio kept) and re-encode. PNG is kept for PNG sources
 * or when transparency is found; otherwise JPEG q≈0.85 over white. Throws LogoError with a typed code.
 */
export async function processLogoFile(file: File): Promise<CompanyLogo> {
  const early = checkLogoSource(file);
  if (early) throw new LogoError(early);
  let image: HTMLImageElement;
  try { image = await loadImage(await readAsDataUrl(file)); } catch { throw new LogoError('unreadable'); }
  const sourceWidth = image.naturalWidth, sourceHeight = image.naturalHeight;
  if (!sourceWidth || !sourceHeight) throw new LogoError('unreadable');

  const render = (scale: number, mime: CompanyLogo['mime']) => {
    const size = logoPixelSize(sourceWidth, sourceHeight, scale);
    const canvas = document.createElement('canvas');
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new LogoError('unreadable');
    if (mime === 'image/jpeg') { context.fillStyle = '#ffffff'; context.fillRect(0, 0, size.width, size.height); }
    context.drawImage(image, 0, 0, size.width, size.height);
    return { canvas, context, ...size };
  };
  const hasAlpha = () => {
    const { context, width, height } = render(1, 'image/png');
    const data = context.getImageData(0, 0, width, height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
    return false;
  };
  const transparent = hasAlpha();
  const preferred: CompanyLogo['mime'] = transparent || file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  // PNG first when preferred; a heavy opaque PNG falls back to JPEG, a heavy transparent one shrinks further.
  const attempts: { scale: number; mime: CompanyLogo['mime'] }[] = [];
  for (const scale of [1, .75, .5, .35]) {
    attempts.push({ scale, mime: preferred });
    if (preferred === 'image/png' && !transparent) attempts.push({ scale, mime: 'image/jpeg' });
  }
  for (const { scale, mime } of attempts) {
    const { canvas, width, height } = render(scale, mime);
    const dataUrl = canvas.toDataURL(mime, mime === 'image/jpeg' ? 0.85 : undefined);
    const candidate: CompanyLogo = { dataUrl, width, height, mime };
    if (dataUrl.startsWith(`data:${mime};base64,`) && isValidLogo(candidate)) return candidate;
  }
  throw new LogoError('too-large');
}
