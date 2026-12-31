// Labels of the customer page (#57). Italian and English; any other PDF language uses English labels
// (the document content stays as the professional wrote it). Trade vocabulary, no «portale», no «firma».
export type PublicLang = 'it' | 'en';

const IT = {
  loading: 'Caricamento del preventivo…',
  quote: 'Preventivo',
  number: 'n.',
  for: 'Per',
  date: 'Data',
  vatNo: 'P. IVA',
  taxCode: 'C.F.',
  unitSqm: 'mq',
  validUntil: 'Valido fino al',
  revision: 'versione',
  contacts: 'Contatti',
  works: 'Descrizione dei lavori',
  moreInfo: 'Altre informazioni',
  detail: 'Dettaglio',
  optional: 'Voci facoltative',
  optionalNote: 'Non comprese nel totale',
  notes: 'Note',
  conditions: 'Condizioni',
  payment: 'Pagamento',
  total: 'Totale',
  qtyAt: '{qty} {unit} × {price}',
  walls: 'pareti',
  ceiling: 'soffitto',
  contactTitle: 'Parla con l’impresa',
  contactIntro: 'Per domande, o per confermare il preventivo, contatta direttamente l’impresa.',
  viaWhatsapp: 'Scrivi su WhatsApp',
  viaPhone: 'Chiama',
  viaEmail: 'Manda un’email',
  notFoundTitle: 'Link non valido',
  notFoundText: 'Il link è scaduto, è stato ritirato o non è completo. Chiedi all’impresa di mandartene uno nuovo.',
  supersededTitle: 'È disponibile una versione aggiornata',
  supersededText: 'L’impresa ti ha mandato una versione più recente di questo preventivo. Apri l’ultimo link che hai ricevuto o chiedine uno nuovo.',
  rateLimitedTitle: 'Troppe richieste',
  rateLimitedText: 'Riprova tra un minuto.',
  notActiveTitle: 'Pagina non ancora attiva',
  notActiveText: 'L’impresa non ha ancora attivato i preventivi online. Chiedile di mandarti il preventivo in PDF.',
  unavailableTitle: 'Preventivo non raggiungibile',
  unavailableText: 'Controlla la connessione e riprova.',
  retry: 'Riprova',
  downloadPdf: 'Scarica PDF',
  preparingPdf: 'Preparo il PDF…',
  pdfError: 'PDF non riuscito. Controlla la connessione e riprova.',
  madeWith: 'Preventivo inviato con Myllo',
  questionRef: 'Buongiorno, ho una domanda sul preventivo {ref}',
};

type Labels = typeof IT;

const EN: Labels = {
  loading: 'Loading the quote…',
  quote: 'Quote',
  number: 'no.',
  for: 'For',
  date: 'Date',
  vatNo: 'VAT no.',
  taxCode: 'Tax code',
  unitSqm: 'sqm',
  validUntil: 'Valid until',
  revision: 'version',
  contacts: 'Contacts',
  works: 'Description of works',
  moreInfo: 'Further information',
  detail: 'Details',
  optional: 'Optional items',
  optionalNote: 'Not included in the total',
  notes: 'Notes',
  conditions: 'Conditions',
  payment: 'Payment',
  total: 'Total',
  qtyAt: '{qty} {unit} × {price}',
  walls: 'walls',
  ceiling: 'ceiling',
  contactTitle: 'Talk to the company',
  contactIntro: 'For questions, or to confirm the quote, contact the company directly.',
  viaWhatsapp: 'Write on WhatsApp',
  viaPhone: 'Call',
  viaEmail: 'Send an email',
  notFoundTitle: 'Link not valid',
  notFoundText: 'The link has expired, was withdrawn or is incomplete. Ask the company to send you a new one.',
  supersededTitle: 'An updated version is available',
  supersededText: 'The company sent you a newer version of this quote. Open the latest link you received or ask for a new one.',
  rateLimitedTitle: 'Too many requests',
  rateLimitedText: 'Try again in a minute.',
  notActiveTitle: 'Page not active yet',
  notActiveText: 'The company has not switched on online quotes yet. Ask them to send you the quote as a PDF.',
  unavailableTitle: 'Quote not reachable',
  unavailableText: 'Check your connection and try again.',
  retry: 'Try again',
  downloadPdf: 'Download PDF',
  preparingPdf: 'Preparing the PDF…',
  pdfError: 'The PDF could not be created. Check your connection and try again.',
  madeWith: 'Quote sent with Myllo',
  questionRef: 'Hello, I have a question about quote {ref}',
};

export type LabelKey = keyof Labels;

/** Page language from the PDF language of the document: Italian or English labels. */
export const publicLang = (lang: unknown): PublicLang => (typeof lang === 'string' && /^it\b/i.test(lang)) || !lang ? 'it' : 'en';

export function label(lang: PublicLang, key: LabelKey, values: Record<string, string> = {}): string {
  const text = (lang === 'en' ? EN : IT)[key];
  return text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
}
