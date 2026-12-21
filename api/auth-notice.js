// "Your password was changed" email (#7). Neon Auth has no password-changed event: the
// browser calls this after a successful reset with the sealed notice that auth-email.js put
// in the recovery link. The seal fixes the recipient; the caller chooses nothing.
import { APP_ORIGIN, openNotice } from './_lib/resetNotice.js';

const MAX_BODY_BYTES = 4096;
const SUBJECT = 'La password di Myllo è stata modificata';
const PARAGRAPHS = [
  'La password del tuo account Myllo è stata modificata.',
  'Se sei stato tu, non devi fare nulla.',
  'Se non sei stato tu, apri Myllo (myllo.tyave.com), scegli “Password dimenticata?” nella pagina di accesso e richiedi subito un nuovo recupero. Controlla anche che la tua casella email sia protetta.',
];
// Identical for every delivery of the same notice: Resend requires it for a repeated key.
const CONTENT = {
  subject: SUBJECT,
  text: PARAGRAPHS.join('\n\n'),
  html: '<!doctype html><html lang="it"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div style="max-width:480px;margin:auto;padding:20px;font:16px/1.55 Arial;color:#103f39"><b style="font:bold 26px Georgia">Myllo</b><h1 style="font:30px Georgia">' + SUBJECT + '</h1>' + PARAGRAPHS.map(p => '<p>' + p + '</p>').join('') + '</div></body></html>',
};

const reply = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

async function boundedText(req) {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, size).toString('utf8');
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(value));
  }
}

export default {
  async fetch(req) {
    if (req.method !== 'POST') return reply(405);
    if (req.headers.get('origin') !== APP_ORIGIN) return reply(403);
    let notice;
    try {
      const raw = await boundedText(req);
      if (raw === null) return reply(413);
      notice = JSON.parse(raw)?.notice;
    } catch { return reply(400); }
    const key = process.env.RESEND_AUTH_API_KEY;
    if (!key?.trim() || key === process.env.RESEND_API_KEY) return reply(503);
    const sealed = openNotice(notice, key);
    if (!sealed) return reply(400);
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(2500), redirect: 'error',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
          'Idempotency-Key': 'auth-notice/' + sealed.eventId },
        body: JSON.stringify({ from: 'Myllo <accesso@mail.tyave.com>', to: [sealed.email], ...CONTENT }),
      });
      return reply(response.ok ? 204 : 502);
    } catch { return reply(502); }
  },
};
