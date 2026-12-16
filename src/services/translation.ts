import { supabase } from '../integrations/supabase/client';
import { translateHtml } from '../i18n/pdf';
import toast from 'react-hot-toast';

/**
 * translateHtmlViaGemini
 * - Tries to call the Supabase Edge Function 'translate' to translate HTML using Gemini.
 * - Retries a few times with exponential backoff if the function returns errors (e.g. 502).
 * - If all attempts fail, returns a local translation via translateHtml(...) as a safe fallback.
 *
 * NOTE: to avoid spamming the user with many toasts (generatePDF calls many translates),
 * we show a fallback notification only once per application session.
 */

let _fallbackNotified = false;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const translateHtmlViaGemini = async (html: string, targetLang: string): Promise<string> => {
  const MAX_ATTEMPTS = 3;
  const BACKOFF_MS = [0, 300, 900]; // attempt delays: immediate, 300ms, 900ms

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await sleep(BACKOFF_MS[attempt]);
    }

    try {
      const res = await supabase.functions.invoke('translate', { body: { html, targetLang } });

      // In some runtimes supabase.functions.invoke returns an error property
      if (res.error) {
        // If it's the last attempt we will fallback below
        // but continue the retry loop for other attempts
        // eslint-disable-next-line no-console
        console.warn('[translate] attempt failed', { attempt, error: res.error });
        continue;
      }

      const data = res.data as any;
      if (!data || typeof data.translatedHtml !== 'string') {
        // Unexpected shape; try again (or fallback later)
        // eslint-disable-next-line no-console
        console.warn('[translate] invalid response shape from function', { attempt, data });
        continue;
      }

      // Success path
      return data.translatedHtml;
    } catch (err) {
      // Network/502/other error; log and retry (unless last attempt)
      // eslint-disable-next-line no-console
      console.warn('[translate] remote translation attempt error', { attempt, err });
      continue;
    }
  }

  // All attempts failed -> fallback to local translator.
  // Notify user once per session (so multiple internal translations during PDF generation won't spam)
  if (!_fallbackNotified) {
    _fallbackNotified = true;
    try {
      toast.error('Servizio di traduzione remoto non disponibile — verrà usata una traduzione locale (verificare il PDF).', { duration: 8000 });
    } catch {
      // ignore toast errors
    }
  }

  try {
    return translateHtml(html, targetLang);
  } catch (e) {
    // Final safe fallback: return original html
    // eslint-disable-next-line no-console
    console.error('[translate] local translation fallback failed', e);
    return html;
  }
};