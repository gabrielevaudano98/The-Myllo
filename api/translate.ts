type VercelRequest = { method?: string; body?: unknown };
type VercelResponse = { status: (code: number) => VercelResponse; json: (body: unknown) => void };

const escapePromptValue = (value: string) => value.slice(0, 20);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo non supportato.' });
    return;
  }

  const { html, targetLang } = (req.body || {}) as { html?: string; targetLang?: string };
  const apiKey = process.env.GEMINI_API_KEY;
  const allowedLanguages = new Set(['it', 'en', 'fr', 'de', 'es', 'pt', 'nl', 'pl']);
  if (!apiKey) {
    res.status(503).json({ error: 'Traduzione AI non configurata.' });
    return;
  }
  if (typeof html !== 'string' || html.length > 40_000 || !targetLang || !allowedLanguages.has(targetLang)) {
    res.status(400).json({ error: 'Richiesta di traduzione non valida.' });
    return;
  }

  try {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const endpoint = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`);
    endpoint.searchParams.set('key', apiKey);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Translate the visible text in this HTML into language code ${escapePromptValue(targetLang)}. Preserve all HTML tags and attributes exactly. Return only the translated HTML.\n\n${html}` }] }],
        generationConfig: { temperature: 0.1 },
      }),
    });
    if (!response.ok) {
      console.error('[translate] Gemini request failed:', response.status);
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
    console.error('[translate] request failed:', error);
    res.status(500).json({ error: 'Errore durante la traduzione.' });
  }
}
