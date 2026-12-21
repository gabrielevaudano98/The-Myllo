type VercelRequest = { method?: string; headers?: Record<string, string | string[] | undefined>; body?: unknown };
type VercelResponse = {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
  setHeader?: (name: string, value: string) => void;
};

import { bearerToken, verifySession } from './_lib/session.ts';
import { createRateLimiter, fetchWithTimeout, PROVIDER_TIMEOUT_MS } from './_lib/limits.ts';
import { createLogger, newRequestId } from '../src/services/logger.ts';

const MAX_HTML_LENGTH = 40_000;

export const RATE_LIMIT_MAX = 30;
export const RATE_LIMIT_WINDOW_MS = 60_000;
const limiter = createRateLimiter(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
export const resetRateLimit = limiter.reset;
const takeSlot = limiter.take;

const escapePromptValue = (value: string) => value.slice(0, 20);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const log = createLogger({ context: { route: 'translate', requestId: newRequestId() } });
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo non supportato.' });
    return;
  }

  const authorization = bearerToken(req.headers);
  if (!authorization) {
    res.status(401).json({ error: 'Accedi per usare la traduzione AI.' });
    return;
  }
  const dataApiUrl = process.env.VITE_NEON_DATA_API_URL;
  if (!dataApiUrl) {
    res.status(503).json({ error: 'Neon Data API non configurata.' });
    return;
  }
  const userId = await verifySession(authorization, dataApiUrl);
  if (!userId) {
    res.status(401).json({ error: 'Sessione non valida o scaduta.' });
    return;
  }
  const retryAfter = takeSlot(userId);
  if (retryAfter) {
    res.setHeader?.('Retry-After', String(retryAfter));
    res.status(429).json({ error: 'Troppe richieste di traduzione. Riprova tra poco.', retryAfter });
    return;
  }

  const rawBody = req.body;
  if (rawBody !== undefined && rawBody !== null && (typeof rawBody !== 'object' || Array.isArray(rawBody))) {
    res.status(400).json({ error: 'Richiesta di traduzione non valida.' });
    return;
  }
  const { html, targetLang } = (rawBody || {}) as { html?: unknown; targetLang?: unknown };
  if (typeof html === 'string' && html.length > MAX_HTML_LENGTH) {
    res.status(413).json({ error: 'Testo troppo lungo da tradurre.' });
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  const allowedLanguages = new Set(['it', 'en', 'fr', 'de', 'es', 'pt', 'nl', 'pl']);
  if (!apiKey) {
    res.status(503).json({ error: 'Traduzione AI non configurata.' });
    return;
  }
  if (typeof html !== 'string' || !html.trim() || typeof targetLang !== 'string' || !allowedLanguages.has(targetLang)) {
    res.status(400).json({ error: 'Richiesta di traduzione non valida.' });
    return;
  }

  try {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const endpoint = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`);
    endpoint.searchParams.set('key', apiKey);
    const response = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Translate the visible text in this HTML into language code ${escapePromptValue(targetLang)}. Preserve all HTML tags and attributes exactly. Return only the translated HTML.\n\n${html}` }] }],
        generationConfig: { temperature: 0.1 },
      }),
    }, PROVIDER_TIMEOUT_MS);
    if (!response.ok) {
      log.error('provider_failed', { status: response.status });
      res.status(502).json({ error: 'Traduzione AI non disponibile.' });
      return;
    }
    const data = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const translatedHtml = data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
    if (!translatedHtml) {
      res.status(502).json({ error: 'Risposta di traduzione non valida.' });
      return;
    }
    res.status(200).json({ translatedHtml });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      log.error('provider_timeout');
      res.status(504).json({ error: 'La traduzione ha impiegato troppo tempo. Riprova.' });
      return;
    }
    log.error('request_failed', { error });
    res.status(500).json({ error: 'Errore durante la traduzione.' });
  }
}
