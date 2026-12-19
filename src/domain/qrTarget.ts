export type QrTargetResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'empty' | 'spaces' | 'protocol' | 'invalid'; message: string };

const MESSAGES = {
  empty: 'Nessun sito web nel profilo aziendale: il QR non verrà inserito.',
  spaces: 'L’indirizzo del sito contiene spazi: correggilo nel profilo aziendale.',
  protocol: 'Il sito deve iniziare con http:// o https://: altri protocolli non sono ammessi nel QR.',
  invalid: 'L’indirizzo del sito non è valido: correggilo nel profilo aziendale.',
} as const;

const fail = (reason: keyof typeof MESSAGES): QrTargetResult => ({ ok: false, reason, message: MESSAGES[reason] });

// Normalises the company website into the exact address the QR will open.
export function resolveQrTarget(raw?: string | null): QrTargetResult {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return fail('empty');
  if (/\s/.test(value)) return fail('spaces');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  // "example.com:8080" looks like a scheme; treat host:port as protocol-less.
  const hostPort = /^[^/?#:]+:\d+(?:[/?#]|$)/.test(value);
  if (scheme && !hostPort && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return fail('protocol');
  let candidate = value;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    if (!/^https?:\/\//i.test(value)) return fail('protocol');
  } else if (value.startsWith('//')) candidate = `https:${value}`;
  else candidate = `https://${value}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail('protocol');
    if (!url.hostname || (!url.hostname.includes('.') && url.hostname !== 'localhost')) return fail('invalid');
    return { ok: true, url: url.href };
  } catch { return fail('invalid'); }
}
