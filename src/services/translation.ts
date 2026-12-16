import { translateHtml } from '../i18n/pdf';
import toast from 'react-hot-toast';

let fallbackNotified = false;

export const translateHtmlViaGemini = async (html: string, targetLang: string): Promise<string> => {
  try {
    const response = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html, targetLang }),
    });
    if (!response.ok) throw new Error(`Translation endpoint returned ${response.status}`);
    const data = await response.json();
    if (typeof data.translatedHtml !== 'string') throw new Error('Invalid translation response');
    return data.translatedHtml;
  } catch (error) {
    if (!fallbackNotified) {
      fallbackNotified = true;
      toast.error('Traduzione AI non disponibile: verrà usata la traduzione locale. Controlla il PDF.', { duration: 8000 });
    }
    try {
      return translateHtml(html, targetLang);
    } catch (fallbackError) {
      console.error('[translate] local fallback failed', fallbackError);
      return html;
    }
  }
};
