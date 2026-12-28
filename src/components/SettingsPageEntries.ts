// Index of Impostazioni (#209): one entry per topic, its current state in one line and the
// words people search for. Pure: no React, no network.
import type { CompanySettings } from '../../types';
import { normalizePdfStyle, PDF_COLORS, PDF_TEMPLATES } from '../domain/pdfStyle.ts';
import { SETTINGS_PAGE_TITLES, type Route, type SettingsPageId } from '../navigation/routes.ts';

export type SettingsEntryId = SettingsPageId | 'prezzi' | 'moduli' | 'aspetto-pdf' | 'dati' | 'eliminati';

/** A field or panel inside a page: `target` is the element that receives the focus. */
export interface SettingsPart { label: string; words?: string; target: string }

export interface SettingsEntry {
  id: SettingsEntryId;
  title: string;
  /** What is set now, or what the page is for when there is nothing to show. */
  summary: string;
  /** Something useful is missing: shown as «Da completare». */
  incomplete?: boolean;
  route: Route;
  words: string;
  parts: SettingsPart[];
}
export interface SettingsEntryGroup { label: string; entries: SettingsEntry[] }

export interface SettingsIndexInput {
  settings: CompanySettings;
  accountEmail?: string;
  /** The person works in more than one impresa. */
  severalWorkspaces?: boolean;
  theme: 'light' | 'dark' | 'system';
  collaborators: { count: number; invites: number; owner: boolean };
  /** The code of the next quote, once the server told it. */
  nextQuoteCode?: string;
  /** A Collaboratore reads the company settings: nothing is left for them to complete. */
  readOnly?: boolean;
}

const has = (value?: string | null) => Boolean(value?.trim());
const list = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} e ${words[words.length - 1]}`;

/** What a customer expects on a quote and is still empty. */
export function missingCompanyData(settings: CompanySettings): string[] {
  return [
    !has(settings.name) && 'ragione sociale',
    !has(settings.vat) && !has(settings.cf) && 'partita IVA',
    !has(settings.address) && 'indirizzo',
    !has(settings.email) && !has(settings.phone) && 'un contatto',
  ].filter((item): item is string => Boolean(item));
}

export function termsSummary(terms: CompanySettings['pricingDefaults']): string {
  if (!terms) return 'Non impostate: prezzi IVA esclusa';
  const vat = terms.vat.mode === 'rate' ? `IVA ${terms.vat.ratePct}%` : terms.vat.mode === 'forfettario' ? 'Regime forfettario' : 'IVA esclusa';
  return [vat, terms.validityDays && `valido ${terms.validityDays} ${terms.validityDays === 1 ? 'giorno' : 'giorni'}`,
    terms.payment?.depositPct && `acconto ${terms.payment.depositPct}%`].filter(Boolean).join(' · ');
}

function pdfSummary(settings: CompanySettings): string {
  const set = [has(settings.disclaimer) && 'condizioni', has(settings.footnote) && 'nota finale', has(settings.website) && 'QR del sito'].filter((item): item is string => Boolean(item));
  if (!set.length) return 'Condizioni, nota finale e QR del sito';
  const text = list(set);
  return `Nel PDF: ${text}`;
}

function pdfStyleSummary(settings: CompanySettings): string {
  const style = normalizePdfStyle(settings.pdfStyle);
  const template = PDF_TEMPLATES.find(item => item.value === style.template)?.label;
  const color = PDF_COLORS.find(item => item.value === style.color)?.label ?? 'Il tuo colore';
  return `Template ${template} · ${color}`;
}

const THEME = { light: 'Tema chiaro', dark: 'Tema scuro', system: 'Tema come il dispositivo' } as const;

export function settingsIndex({ settings, accountEmail, severalWorkspaces, theme, collaborators, nextQuoteCode, readOnly }: SettingsIndexInput): SettingsEntryGroup[] {
  const page = (id: SettingsPageId, rest: Omit<SettingsEntry, 'id' | 'title' | 'route'>): SettingsEntry =>
    ({ id, title: SETTINGS_PAGE_TITLES[id], route: { name: 'settings', page: id }, ...rest });
  const missing = missingCompanyData(settings);
  const modules = settings.savedModules?.length ?? 0;
  const replyTo = settings.replyTo?.trim() || settings.email?.trim();
  return [
    { label: 'La tua impresa', entries: [
      page('azienda', {
        summary: missing.length ? `${missing.length > 1 ? 'Mancano' : 'Manca'} ${list(missing)}` : settings.name.trim(),
        incomplete: missing.length > 0 && !readOnly, words: 'azienda impresa ditta profilo intestazione anagrafica',
        parts: [
          { label: 'Ragione sociale', words: 'nome ditta', target: 'settings-name' },
          { label: 'Partita IVA', words: 'piva p.iva', target: 'settings-vat' },
          { label: 'Codice fiscale', words: 'cf', target: 'settings-cf' },
          { label: 'Indirizzo', words: 'via sede città cap', target: 'settings-address' },
          { label: 'Email e telefono', words: 'contatti pec cellulare numero', target: 'settings-email' },
          { label: 'Logo', words: 'marchio immagine', target: 'settings-logo' },
        ],
      }),
      page('collaboratori', {
        summary: [collaborators.count > 1 ? `${collaborators.count} persone` : collaborators.owner ? 'Invita chi lavora con te' : 'Chi lavora con te',
          collaborators.invites && `${collaborators.invites} ${collaborators.invites === 1 ? 'invito' : 'inviti'} in attesa`].filter(Boolean).join(' · '),
        words: 'invita inviti persone dipendenti squadra socio soci permessi ruoli titolare utenti', parts: [],
      }),
    ] },
    { label: 'Preventivi', entries: [
      { id: 'prezzi', title: 'I miei prezzi', summary: 'Le lavorazioni che fai, con il tuo prezzo', route: { name: 'catalog' },
        words: 'listino catalogo lavorazioni prezzo tariffe materiali tinteggiatura', parts: [] },
      { id: 'moduli', title: 'Testi pronti', summary: modules ? `${modules} ${modules === 1 ? 'testo' : 'testi'} da inserire nei preventivi` : 'Descrizioni e clausole da inserire nei preventivi',
        route: { name: 'modules' }, words: 'moduli modelli template clausole descrizioni', parts: [] },
      page('numerazione', {
        summary: nextQuoteCode ? `Il prossimo sarà ${nextQuoteCode}` : 'Come si scrive il codice dei preventivi',
        words: 'numero numeri codice codici progressivo protocollo formato anno mese prefisso sigla contatore',
        parts: [
          { label: 'Prossimo numero', words: 'continua conto partenza inizio', target: 'numbering-next' },
          { label: 'Testo iniziale del codice', words: 'prefisso sigla lettere', target: 'numbering-prefix' },
        ],
      }),
      page('condizioni', {
        summary: termsSummary(settings.pricingDefaults), words: 'iva pagamento commerciali documento',
        parts: [
          { label: 'IVA dei nuovi preventivi', words: 'aliquota forfettario 22 10 4', target: 'settings-pricingDefaults' },
          { label: 'Validità dell’offerta', words: 'scadenza giorni', target: 'settings-validityDays' },
          { label: 'Acconto alla conferma', words: 'anticipo caparra pagamento', target: 'settings-depositPct' },
        ],
      }),
      page('pdf', {
        summary: pdfSummary(settings), words: 'documento stampa fondo',
        parts: [
          { label: 'Termini e condizioni', words: 'clausole disclaimer', target: 'settings-disclaimer' },
          { label: 'Nota finale', words: 'footer piè di pagina ringraziamento', target: 'settings-footnote' },
          { label: 'Sito web per il QR code', words: 'link internet codice', target: 'settings-website' },
        ],
      }),
      { id: 'aspetto-pdf', title: 'Aspetto del PDF', summary: pdfStyleSummary(settings), route: { name: 'pdf-style' }, words: 'grafica stile layout modello modelli template classico moderno minimalista alternativo elegante tecnico colore colori carattere font scrittura grandezza dimensione logo documento stampa', parts: [] },
      page('email', {
        summary: replyTo ? `Arrivano a ${replyTo}` : 'Scegli dove ti rispondono i clienti', words: 'invio posta mail risposta clienti mittente', parts: [],
      }),
      page('richiami', {
        summary: settings.crm === false ? 'Nascosti in tutta l’app' : 'Visibili in tutta l’app',
        words: 'crm mini micro stato inviato accettato rifiutato attesa prossimo passo promemoria richiamare seguire esito semplice nascondi', parts: [],
      }),
      page('note', {
        summary: settings.notes === false ? 'Nascoste in tutta l’app' : 'Visibili in clienti, cantieri e preventivi',
        words: 'appunti annotazioni promemoria attività cose da fare checklist todo compiti dettatura voce nascondi', parts: [],
      }),
    ] },
    { label: 'Account e app', entries: [
      page('notifiche', {
        summary: 'Avvisi su questo dispositivo per attività e richiami',
        words: 'notifica avvisi avviso promemoria push ricordami suoneria telefono orario ora attività cose da fare', parts: [],
      }),
      page('account', {
        summary: accountEmail || 'Uscita, password e dispositivi', words: 'accesso login profilo',
        parts: [
          { label: 'Esci dall’account', words: 'logout uscire disconnetti', target: 'account' },
          ...(severalWorkspaces ? [{ label: 'Cambia impresa', words: 'altra azienda', target: 'account' }] : []),
          { label: 'Sicurezza dell’account', words: 'google metodi accesso dispositivi connessi sessioni revoca', target: 'sicurezza' },
        ],
      }),
      { id: 'dati', title: 'Importa, esporta e privacy', summary: 'Clienti, copia dei dati, chiusura dell’account', route: { name: 'import-export' },
        words: 'dati csv excel json backup copia importare esportare scaricare rubrica clienti accordo gdpr elimina cancella account', parts: [] },
      { id: 'eliminati', title: 'Eliminati', summary: 'Clienti e preventivi da ripristinare entro 30 giorni', route: { name: 'trash' },
        words: 'cestino recupera ripristina cancellati', parts: [] },
      page('app', {
        summary: THEME[theme], words: 'applicazione dispositivo',
        parts: [
          { label: 'Tema chiaro o scuro', words: 'colori notte dark light sistema', target: 'aspetto' },
          { label: 'Spazio sul dispositivo', words: 'memoria foto cache libera pulizia archiviazione', target: 'dispositivo' },
          { label: 'Versione dell’app', words: 'aggiornamento informazioni', target: 'informazioni' },
        ],
      }),
    ] },
  ];
}

export interface SettingsMatch { key: string; title: string; context: string; entry: SettingsEntry; target?: string }

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9%]+/g, ' ').trim();

/** Every typed word must start a word of the entry; names come before synonyms. */
export function searchSettings(groups: SettingsEntryGroup[], query: string): SettingsMatch[] {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const matches = (text: string) => { const tokens = fold(text).split(' '); return words.every(word => tokens.some(token => token.startsWith(word))); };
  const found: { rank: number; match: SettingsMatch }[] = [];
  for (const { label, entries } of groups) for (const entry of entries) {
    const byTitle = matches(entry.title);
    if (byTitle || matches(`${entry.title} ${entry.words}`)) found.push({ rank: byTitle ? 0 : 2, match: { key: entry.id, title: entry.title, context: label, entry } });
    for (const part of entry.parts) {
      const byLabel = matches(part.label);
      if (byLabel || matches(`${part.label} ${part.words ?? ''}`)) {
        found.push({ rank: byLabel ? 1 : 3, match: { key: `${entry.id}/${part.label}`, title: part.label, context: entry.title, entry, target: part.target } });
      }
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map(item => item.match);
}
