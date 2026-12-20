export const PDF_LANGUAGES = ['it', 'en', 'fr', 'es', 'de', 'pl'] as const;
export const DEFAULT_PDF_LANGUAGE = 'it';

const normalize = (value?: string | null): string | undefined => {
  const lang = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (PDF_LANGUAGES as readonly string[]).includes(lang) ? lang : undefined;
};

/** Language preselected when the PDF options open: document, then client, then Italian (#33). */
export function resolvePdfLanguage(documentLanguage?: string | null, clientLanguage?: string | null): string {
  return normalize(documentLanguage) ?? normalize(clientLanguage) ?? DEFAULT_PDF_LANGUAGE;
}
