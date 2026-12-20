/** Pure size/plan logic for the email attachment (#116). Sizes are of the base64 payload actually sent. */

/** Maximum base64 length accepted by /api/send-quote. */
export const EMAIL_BASE64_LIMIT = 3_500_000;

/** Encoded (base64) length of a binary payload of the given size. */
export const encodedSize = (bytes: number): number => Math.ceil(Math.max(0, bytes) / 3) * 4;

export interface LightTier { id: string; maxDimension: number; quality: number; }

/** Gentlest first: the first copy that fits is the one offered. */
export const LIGHT_TIERS: readonly LightTier[] = [
  { id: 'light-1', maxDimension: 1600, quality: 0.75 },
  { id: 'light-2', maxDimension: 1200, quality: 0.6 },
  { id: 'light-3', maxDimension: 800, quality: 0.5 },
];

export interface LightAttempt { tier: LightTier; base64Length: number; imageCount: number; }

export type EmailAttachmentPlan =
  | { kind: 'send-original'; base64Length: number }
  | { kind: 'offer-light'; original: number; attempt: LightAttempt }
  | { kind: 'blocked'; reason: 'no-images' | 'incompressible'; base64Length: number; message: string };

export const fitsEmailLimit = (base64Length: number, limit = EMAIL_BASE64_LIMIT) => base64Length <= limit;

/** Decoded file size shown to people: base64 carries 3 bytes in every 4 characters. */
export const mb = (base64Length: number) => `${(Math.floor(base64Length * 3 / 4) / 1_000_000).toFixed(1).replace('.', ',')} MB`;

/**
 * Decide what to do. `hasImages` tells whether the original PDF embeds photos;
 * `attempts` are the real encoded sizes of the light copies tried (in tier order).
 * Nothing is ever removed: if no copy fits the request is blocked.
 */
export function planEmailAttachment(
  originalBase64Length: number, hasImages: boolean, attempts: readonly LightAttempt[], limit = EMAIL_BASE64_LIMIT,
): EmailAttachmentPlan {
  if (fitsEmailLimit(originalBase64Length, limit)) return { kind: 'send-original', base64Length: originalBase64Length };
  if (!hasImages) {
    return { kind: 'blocked', reason: 'no-images', base64Length: originalBase64Length,
      message: `Il PDF pesa ${mb(originalBase64Length)} e supera il limite di ${mb(limit)} per l’email, ma non contiene immagini da ridurre. Scaricalo e invialo con un altro mezzo, oppure alleggerisci il contenuto del preventivo.` };
  }
  const fit = attempts.find(a => fitsEmailLimit(a.base64Length, limit));
  if (fit) return { kind: 'offer-light', original: originalBase64Length, attempt: fit };
  const best = attempts.length ? Math.min(...attempts.map(a => a.base64Length)) : originalBase64Length;
  return { kind: 'blocked', reason: 'incompressible', base64Length: originalBase64Length,
    message: `Il PDF pesa ${mb(originalBase64Length)} e anche la copia più leggera (${mb(best)}) supera il limite di ${mb(limit)}. Nessun allegato è stato rimosso e nulla è stato inviato: scarica il PDF originale per inviarlo con un altro mezzo, oppure scegli tu quali immagini escludere.` };
}

/** Final guard: a request body is never built for a payload over the limit. */
export const canSend = (base64Length: number, limit = EMAIL_BASE64_LIMIT) => base64Length > 0 && fitsEmailLimit(base64Length, limit);

/** Target size for a downscale keeping the aspect ratio; never enlarges. */
export function scaledSize(width: number, height: number, maxDimension: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxDimension || longest <= 0) return { width, height };
  const k = maxDimension / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
