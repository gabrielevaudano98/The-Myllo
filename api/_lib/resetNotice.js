// Sealed "password changed" notice (#7), shared by auth-email.js and auth-notice.js.
// Plain JavaScript on purpose: the two functions are .js files, which Vercel does not
// compile, so a relative ".ts" import from them would not be rewritten and would crash.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync } from 'node:crypto';

export const APP_ORIGIN = 'https://myllo.tyave.com';
const AAD = Buffer.from('myllo/reset-notice/v1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const SEAL = /^[A-Za-z0-9_-]{40,2000}$/;

const derive = (secret, info) => Buffer.from(hkdfSync('sha256', secret, 'myllo', info, 32));

export function sealNotice({ email, eventId, expiresAt }, secret) {
  const plain = Buffer.from(JSON.stringify({ e: email, i: eventId, x: expiresAt }));
  // Synthetic IV (keyed hash of the plaintext), not a random one: Neon redelivers an event
  // with the same Resend Idempotency-Key, and Resend refuses that key with a different body.
  // The IV repeats only for an identical plaintext, which yields the identical seal.
  const iv = createHmac('sha256', derive(secret, 'myllo/reset-notice/v1/iv')).update(plain).digest().subarray(0, IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', derive(secret, 'myllo/reset-notice/v1/key'), iv);
  cipher.setAAD(AAD);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The sealed content, or null when malformed, tampered with or expired. */
export function openNotice(notice, secret, now = Date.now()) {
  if (typeof notice !== 'string' || !SEAL.test(notice)) return null;
  try {
    const bytes = Buffer.from(notice, 'base64url');
    if (bytes.toString('base64url') !== notice) return null;
    const decipher = createDecipheriv('aes-256-gcm', derive(secret, 'myllo/reset-notice/v1/key'),
      bytes.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAAD(AAD);
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const plain = Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
    const { e, i, x } = JSON.parse(plain.toString('utf8'));
    if (typeof e !== 'string' || typeof i !== 'string' || !Number.isFinite(x) || x <= now) return null;
    return { email: e, eventId: i, expiresAt: x };
  } catch { return null; }
}
