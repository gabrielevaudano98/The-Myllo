// Quote email with the ARTISAN's brand (#60): their name, logo and contacts; Myllo only in the
// small footer. HTML plus a complete plain-text version. No tracking pixel, no rewritten links.
import { isDeliverableAddress } from './idempotency.ts';

export interface EmailBrand { name?: string | null; email?: string | null; phone?: string | null }

export const DEFAULT_SENDER_ADDRESS = 'preventivi@mail.tyave.com';
const SENDER_SUFFIX = ' tramite Myllo';
const MAX_COMPANY_NAME = 60;
const MAX_LOGO_BASE64 = 270_000; // about 200 KB

/** One line, no control/format/separator characters, bounded by code points. */
export function oneLine(value: unknown, max = 120): string {
  if (typeof value !== 'string') return '';
  const clean = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(clean).slice(0, max).join('').trim();
}

/** Company name safe inside a quoted display name: nothing that can close it or start an address. */
export const senderName = (companyName: unknown) =>
  oneLine(oneLine(companyName, 400).replace(/["\\<>@]/g, ' '), MAX_COMPANY_NAME);

/** `"<Impresa> tramite Myllo" <address>`; the address comes only from the server configuration. */
export function senderHeader(companyName: unknown, configured?: string): string {
  const fallback = configured?.replace(/^The Myllo\s*</i, 'Myllo <') || `Myllo <${DEFAULT_SENDER_ADDRESS}>`;
  const name = senderName(companyName);
  if (!name) return fallback;
  const address = /<([^<>\r\n]+)>\s*$/.exec(fallback)?.[1] ?? fallback.trim();
  return `"${name}${SENDER_SUFFIX}" <${address}>`;
}

export const replyToAddress = (email: unknown): string | null => {
  const value = typeof email === 'string' ? email.trim() : '';
  return isDeliverableAddress(value) ? value : null;
};

/** Company logo as an inline (CID) attachment: data: URLs are blocked by most mail clients. */
export function inlineLogo(logo: unknown): { filename: string; content: string; content_id: string } | null {
  const dataUrl = (logo as { dataUrl?: unknown } | null | undefined)?.dataUrl;
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match || match[2].length > MAX_LOGO_BASE64) return null;
  return { filename: match[1] === 'png' ? 'logo.png' : 'logo.jpg', content: match[2], content_id: 'company-logo' };
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char] as string));

/** Where the customer reads the company's privacy notice (GDPR art. 13): the page behind the link. */
const PRIVACY_LINE = 'Nella stessa pagina trova l’informativa sulla privacy.';

export interface QuoteEmailInput {
  brand: EmailBrand;
  clientName: string;
  quoteNumber: string;
  shareUrl?: string | null;
  logoContentId?: string;
}

export function renderQuoteEmail({ brand, clientName, quoteNumber, shareUrl, logoContentId }: QuoteEmailInput): { subject: string; text: string; html: string } {
  const company = oneLine(brand.name, MAX_COMPANY_NAME);
  const client = oneLine(clientName);
  const number = oneLine(quoteNumber, 20);
  const phone = oneLine(brand.phone, 40);
  const reply = replyToAddress(brand.email);
  const quote = number ? `preventivo n. ${number}` : 'preventivo';

  const subject = `Il tuo preventivo${number ? ` n. ${number}` : ''}${company ? ` da ${company}` : ''}`;
  const greeting = client ? `Buongiorno ${client},` : 'Buongiorno,';
  const intro = `in allegato trova il suo ${quote} in PDF.`;
  const contacts = [
    reply ? 'Per domande può rispondere a questa email.' : '',
    phone ? `Telefono: ${phone}` : '',
  ].filter(Boolean);

  const text = [
    greeting, '', intro,
    ...(shareUrl ? ['', 'Può vedere il preventivo online da qui:', shareUrl, PRIVACY_LINE] : []),
    ...(contacts.length ? ['', ...contacts] : []),
    ...(company ? ['', 'Cordiali saluti,', company] : []),
    '', '--', 'Inviato con Myllo',
  ].join('\n');

  const p = (content: string) => `<p style="margin:0 0 16px">${content}</p>`;
  const header = logoContentId
    ? `<img src="cid:${escapeHtml(logoContentId)}" alt="${escapeHtml(company || 'Logo')}" style="display:block;max-width:200px;max-height:80px;border:0">`
    : company ? `<h1 style="margin:0;font-family:Georgia,serif;font-size:22px;color:#17323a">${escapeHtml(company)}</h1>` : '';
  const button = shareUrl
    ? p('Può vedere il preventivo online da qui:')
      + p(`<a href="${escapeHtml(shareUrl)}" style="display:inline-block;padding:14px 22px;background:#0f4c5c;color:#ffffff;border-radius:6px;font-weight:bold;text-decoration:none">Vedi il preventivo</a>`)
      + p(PRIVACY_LINE)
    : '';
  const html = `<!doctype html>
<html lang="it">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;color:#1f2a2e;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:24px 16px">
<div style="max-width:560px;margin:0 auto">
${header ? `<div style="margin:0 0 24px">${header}</div>` : ''}
${p(escapeHtml(greeting))}
${p(escapeHtml(intro))}
${button}${contacts.length ? p(contacts.map(escapeHtml).join('<br>')) : ''}
${company ? p(`Cordiali saluti,<br><strong>${escapeHtml(company)}</strong>`) : ''}
<p style="margin:32px 0 0;border-top:1px solid #d9d9d9;padding-top:12px;font-size:12px;color:#5f6b70">Inviato con Myllo</p>
</div>
</td></tr></table>
</body>
</html>`;
  return { subject, text, html };
}
