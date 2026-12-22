// Sharing helpers (#57, ADR 0013 §9; also used for collaborator invites, ADR 0011): WhatsApp as a
// standard channel, copy link, email. Pure string builders plus thin browser wrappers (clipboard,
// WebCrypto, the "creator device" flag). No network.
import { CLIENT_PATH, CREATOR_FLAG } from '../public/constants.ts';

const DEFAULT_COUNTRY = '39';

/**
 * International number for wa.me: digits only, no `+`. `+39 …` / `0039 …` keep their prefix; a number
 * without one gets the Italian prefix (landlines «011…» and mobiles «333…» alike). Null if implausible.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) { /* already international */ } else if (digits.startsWith('00')) digits = digits.slice(2);
  else digits = DEFAULT_COUNTRY + digits;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** https://wa.me/<number>?text=… ; without a valid number WhatsApp asks the user to pick the contact. */
export function whatsappUrl(phone: string | null | undefined, text: string): string {
  const number = whatsappNumber(phone);
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(text)}`;
}

/** Customer link: the token stays in the fragment, so it never reaches server logs or a Referer. */
export function shareUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${CLIENT_PATH}#${token}`;
}

export interface ShareMessageInput {
  companyName?: string | null;
  subject?: string | null;
  quoteRef?: string | null;
  url: string;
}

const clean = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

/** Prefilled Italian text: company name, subject and link (the link preview itself is generic). */
export function shareMessage({ companyName, subject, quoteRef, url }: ShareMessageInput): string {
  const company = clean(companyName);
  const what = clean(subject) ? `«${clean(subject)}»` : clean(quoteRef) ? `n. ${clean(quoteRef)}` : '';
  const first = ['Buongiorno, ecco il preventivo', what, company ? `di ${company}` : ''].filter(Boolean).join(' ');
  return `${first}.\nPuò vederlo e rispondere da qui: ${url}`;
}

export function whatsappShareUrl(phone: string | null | undefined, input: ShareMessageInput): string {
  return whatsappUrl(phone, shareMessage(input));
}

/** mailto: with subject and the same text. */
export function mailtoUrl(email: string | null | undefined, input: ShareMessageInput): string {
  const to = email && /^[^\s@,;?]+@[^\s@,;?]+\.[^\s@,;?]+$/.test(email.trim()) ? encodeURIComponent(email.trim()).replace(/%40/g, '@') : '';
  const subjectLine = ['Preventivo', clean(input.quoteRef) ? `n. ${clean(input.quoteRef)}` : '', clean(input.companyName) ? `· ${clean(input.companyName)}` : ''].filter(Boolean).join(' ');
  return `mailto:${to}?subject=${encodeURIComponent(subjectLine)}&body=${encodeURIComponent(shareMessage(input))}`;
}

type ClipboardLike = { writeText(text: string): Promise<void> } | undefined;

/** Copies the link; false when the browser refuses (the caller then shows the link to copy by hand). */
export async function copyText(text: string, clipboard: ClipboardLike = globalThis.navigator?.clipboard): Promise<boolean> {
  try {
    if (!clipboard) return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const base64url = (bytes: Uint8Array) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** 32 random bytes as 43 base64url characters: generated on the device, also offline. */
export function generateShareToken(random: (bytes: Uint8Array) => Uint8Array = bytes => globalThis.crypto.getRandomValues(bytes)): string {
  return base64url(random(new Uint8Array(32)));
}

/** SHA-256 (hex) of the token: the only thing the server stores (myllo_create_share p_token_hash). */
export async function shareTokenHash(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

type StorageLike = Pick<Storage, 'setItem'> | undefined;

/** This device creates links: the customer page opened here is never counted as «Aperto» (R-30). */
export function markShareCreatorDevice(storage: StorageLike = globalThis.localStorage): void {
  try {
    storage?.setItem(CREATOR_FLAG, '1');
  } catch { /* storage blocked: the 60-second rule on the server still applies */ }
}
