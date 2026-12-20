// Stable Idempotency-Key for /api/send-quote (#34): one key per (quote, exact
// document content, recipient, deliberate resend). Retrying the same attempt
// reuses the key, so a double tap or a network retry can never deliver twice;
// only an explicit "send again" after an accepted send bumps `attempt`.

const toHex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');

/** FNV-1a fallback when SubtleCrypto is unavailable (insecure context): still deterministic. */
function fallbackHash(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 16777619) >>> 0; b = Math.imul(b + text.charCodeAt(i), 2246822519) >>> 0; }
  return (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).repeat(2);
}

export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return fallbackHash(text);
  return toHex(await subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export async function sendIdempotencyKey(quoteId: string, pdfBase64: string, recipient: string, attempt = 0): Promise<string> {
  const content = await sha256Hex(pdfBase64);
  const digest = await sha256Hex(`${quoteId}|${content}|${recipient.trim().toLowerCase()}|${attempt}`);
  return `send-${digest.slice(0, 48)}`;
}
