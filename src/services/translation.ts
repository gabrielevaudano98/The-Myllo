import { translateHtml } from '../i18n/pdf';
import toast from 'react-hot-toast';
import { logger } from './logger';

let fallbackNotified = false;

export const TRANSLATION_TIMEOUT_MS = 20000;

export interface TranslateRequestOptions { signal?: AbortSignal; timeoutMs?: number }

export class TranslationAbortError extends Error {
  constructor() { super('Traduzione annullata'); this.name = 'AbortError'; }
}

const getAccessToken = async (): Promise<string | null> => {
  try {
    // Loaded lazily so an unconfigured client never breaks local translation.
    const { supabase } = await import('../integrations/neon/client');
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
};

/** Strict remote translation: throws on network error, timeout, bad response or cancellation. */
export const translateHtmlRemote = async (html: string, targetLang: string, options: TranslateRequestOptions = {}): Promise<string> => {
  const { signal, timeoutMs = TRANSLATION_TIMEOUT_MS } = options;
  if (signal?.aborted) throw new TranslationAbortError();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch('/api/translate', {
      method: 'POST',
      headers,
      body: JSON.stringify({ html, targetLang }),
      signal: controller.signal,
    });
    // 401 (session missing/expired) and 429 (rate limited) are handled like any
    // other failure: callers fall back to the local dictionary.
    if (!response.ok) throw new Error(`Translation endpoint returned ${response.status}`);
    const data = await response.json();
    // A response that arrives after cancellation is discarded.
    if (signal?.aborted) throw new TranslationAbortError();
    if (typeof data.translatedHtml !== 'string') throw new Error('Invalid translation response');
    return data.translatedHtml;
  } catch (error) {
    if (signal?.aborted) throw new TranslationAbortError();
    if (timedOut) throw new Error(`Translation timed out after ${timeoutMs} ms`);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
};

export const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError';

export const translateHtmlViaGemini = async (html: string, targetLang: string, options: TranslateRequestOptions = {}): Promise<string> => {
  try {
    return await translateHtmlRemote(html, targetLang, options);
  } catch (error) {
    if (isAbortError(error)) throw error;
    if (!fallbackNotified) {
      fallbackNotified = true;
      toast.error('Traduzione AI non disponibile: verrà usata la traduzione locale. Controlla il PDF.', { duration: 8000 });
    }
    try {
      return translateHtml(html, targetLang);
    } catch (fallbackError) {
      logger.error('translate.local_fallback_failed', { error: fallbackError });
      return html;
    }
  }
};
