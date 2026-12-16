/**
 * Simple PDF i18n helper.
 *
 * - translateLabel(lang, key) => returns translated string for common PDF labels
 * - translateHtml(html, lang) => parses HTML and replaces text nodes using phrase mappings for the chosen language
 *
 * NOTE: This is a lightweight approach (client-side dictionary + DOM traversal).
 * It preserves HTML structure and only replaces text node content via phrase lookups.
 * Preset modules (ids starting with 'tpl-') should be skipped by the caller.
 */

const LABELS: Record<string, Record<string, string>> = {
  it: {
    PREVENTIVO: 'PREVENTIVO',
    DOCUMENT_NUMBER: 'Documento N°',
    DATE_LABEL: 'Data',
    SUPPLIER: 'FORNITORE',
    CLIENT: 'CLIENTE / DESTINATARIO',
    SUBJECT: 'OGGETTO',
    DESCRIPTION_WORKS: 'DESCRIZIONE LAVORAZIONI',
    ECONOMIC_DETAIL: 'DETTAGLIO ECONOMICO',
    TABLE_DESCR: 'Descrizione',
    TABLE_DETAIL: 'Dettaglio',
    TABLE_UNIT_PRICE: 'Prezzo Un.',
    TABLE_UOM: 'U.M.',
    TABLE_QTY: 'Q.tà',
    TABLE_AMOUNT: 'Importo',
    SUMMARY: 'RIEPILOGO ECONOMICO',
    SUBTOTAL: 'TOTALE IMPONIBILE',
    DISCOUNT: 'SCONTO APPLICATO',
    NET_TOTAL: 'TOTALE NETTO PREVENTIVATO',
    TERMS: 'NOTE E CONDIZIONI GENERALI',
    PAGE_OF: 'Pagina {page} di {total}',
    PROVIDER_NAME_DEFAULT: 'MILLO ARTI'
  },
  en: {
    PREVENTIVO: 'QUOTE',
    DOCUMENT_NUMBER: 'Document No.',
    DATE_LABEL: 'Date',
    SUPPLIER: 'SUPPLIER',
    CLIENT: 'CLIENT / RECIPIENT',
    SUBJECT: 'SUBJECT',
    DESCRIPTION_WORKS: 'WORK DESCRIPTION',
    ECONOMIC_DETAIL: 'ECONOMIC BREAKDOWN',
    TABLE_DESCR: 'Description',
    TABLE_DETAIL: 'Detail',
    TABLE_UNIT_PRICE: 'Unit Price',
    TABLE_UOM: 'UOM',
    TABLE_QTY: 'Qty',
    TABLE_AMOUNT: 'Amount',
    SUMMARY: 'ECONOMIC SUMMARY',
    SUBTOTAL: 'SUBTOTAL',
    DISCOUNT: 'DISCOUNT',
    NET_TOTAL: 'NET TOTAL',
    TERMS: 'TERMS & CONDITIONS',
    PAGE_OF: 'Page {page} of {total}',
    PROVIDER_NAME_DEFAULT: 'MILLO ARTI'
  },
  fr: {
    PREVENTIVO: 'DEVIS',
    DOCUMENT_NUMBER: 'Document n°',
    DATE_LABEL: 'Date',
    SUPPLIER: 'FOURNISSEUR',
    CLIENT: 'CLIENT / DESTINATAIRE',
    SUBJECT: 'OBJET',
    DESCRIPTION_WORKS: 'DESCRIPTION DES TRAVAUX',
    ECONOMIC_DETAIL: 'DÉTAIL ÉCONOMIQUE',
    TABLE_DESCR: 'Description',
    TABLE_DETAIL: 'Détail',
    TABLE_UNIT_PRICE: 'Prix Un.',
    TABLE_UOM: 'U.M.',
    TABLE_QTY: 'Qté',
    TABLE_AMOUNT: 'Montant',
    SUMMARY: 'RÉCAPITULATIF ÉCONOMIQUE',
    SUBTOTAL: 'SOUS-TOTAL',
    DISCOUNT: 'REMISE',
    NET_TOTAL: 'TOTAL NET',
    TERMS: 'MENTIONS & CONDITIONS',
    PAGE_OF: 'Page {page} sur {total}',
    PROVIDER_NAME_DEFAULT: 'MILLO ARTI'
  },
  es: {
    PREVENTIVO: 'PRESUPUESTO',
    DOCUMENT_NUMBER: 'Documento Nº',
    DATE_LABEL: 'Fecha',
    SUPPLIER: 'PROVEEDOR',
    CLIENT: 'CLIENTE / DESTINATARIO',
    SUBJECT: 'ASUNTO',
    DESCRIPTION_WORKS: 'DESCRIPCIÓN DE TRABAJOS',
    ECONOMIC_DETAIL: 'DETALLE ECONÓMICO',
    TABLE_DESCR: 'Descripción',
    TABLE_DETAIL: 'Detalle',
    TABLE_UNIT_PRICE: 'Precio Un.',
    TABLE_UOM: 'U.M.',
    TABLE_QTY: 'Cant.',
    TABLE_AMOUNT: 'Importe',
    SUMMARY: 'RESUMEN ECONÓMICO',
    SUBTOTAL: 'SUBTOTAL',
    DISCOUNT: 'DESCUENTO',
    NET_TOTAL: 'TOTAL NETO',
    TERMS: 'NOTAS Y CONDICIONES',
    PAGE_OF: 'Página {page} de {total}',
    PROVIDER_NAME_DEFAULT: 'MILLO ARTI'
  },
  de: {
    PREVENTIVO: 'ANGEBOT',
    DOCUMENT_NUMBER: 'Dokument Nr.',
    DATE_LABEL: 'Datum',
    SUPPLIER: 'ANBIETER',
    CLIENT: 'KUNDE / EMPFÄNGER',
    SUBJECT: 'BETREFF',
    DESCRIPTION_WORKS: 'BESCHREIBUNG DER ARBEITEN',
    ECONOMIC_DETAIL: 'WIRTSCHAFTLICHE AUFSTELLUNG',
    TABLE_DESCR: 'Beschreibung',
    TABLE_DETAIL: 'Detail',
    TABLE_UNIT_PRICE: 'Stückpreis',
    TABLE_UOM: 'Einh.',
    TABLE_QTY: 'Menge',
    TABLE_AMOUNT: 'Betrag',
    SUMMARY: 'WIRTSCHAFTSÜBERSICHT',
    SUBTOTAL: 'ZWISCHENSUMME',
    DISCOUNT: 'RABATT',
    NET_TOTAL: 'NETTO GESAMTBETRAG',
    TERMS: 'BEDINGUNGEN',
    PAGE_OF: 'Seite {page} von {total}',
    PROVIDER_NAME_DEFAULT: 'MILLO ARTI'
  },
  pl: {
    PREVENTIVO: 'OFERTA',
    DOCUMENT_NUMBER: 'Dokument nr',
    DATE_LABEL: 'Data',
    SUPPLIER: 'DOSTAWCA',
    CLIENT: 'KLIENT / ODBIORCA',
    SUBJECT: 'TEMAT',
    DESCRIPTION_WORKS: 'OPIS PRAC',
    ECONOMIC_DETAIL: 'SZCZEGÓŁY FINANSOWE',
    TABLE_DESCR: 'Opis',
    TABLE_DETAIL: 'Szczegóły',
    TABLE_UNIT_PRICE: 'Cena jedn.',
    TABLE_UOM: 'JM',
    TABLE_QTY: 'Ilość',
    TABLE_AMOUNT: 'Kwota',
    SUMMARY: 'PODSUMOWANIE FINANSOWE',
    SUBTOTAL: 'SUMA CZĘŚCIOWA',
    DISCOUNT: 'RABAT',
    NET_TOTAL: 'SUMA NETTO',
    TERMS: 'WARUNKI I POSTANOWIENIA',
    PAGE_OF: 'Strona {page} z {total}',
    PROVIDER_NAME_DEFAULT: 'MILLO ARTI'
  }
};

// Phrase mapping for translating common sentences inside module HTML (non exhaustive).
// Caller will use translateHtml which performs text-node replacements using this map.
const PHRASES: Record<string, Record<string, string>> = {
  it: {
    'Il lavoro prevede': 'Il lavoro prevede',
    'Mascheratura pavimenti, mobilia e serramenti': 'Mascheratura pavimenti, mobilia e serramenti',
    'Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita': 'Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita',
    '1 mano di fissativo': '1 mano di fissativo',
    'Tinteggiatura pareti e soffitti in due mani': 'Tinteggiatura pareti e soffitti in due mani',
    'Stancil e filettature': 'Stancil e filettature',
    'Il lavoro prevede lo scrostamento della superficie affiorata': 'Il lavoro prevede lo scrostamento della superficie affiorata'
  },
  en: {
    'Il lavoro prevede': 'The work includes',
    'Mascheratura pavimenti, mobilia e serramenti': 'Masking floors, furniture and frames',
    'Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita': 'Preparation of walls and ceilings including removal of flaking paint and necessary fillers',
    '1 mano di fissativo': '1 coat of primer',
    'Tinteggiatura pareti e soffitti in due mani': 'Painting walls and ceilings in two coats',
    'Stancil e filettature': 'Stenciling and trims',
    'Il lavoro prevede lo scrostamento della superficie affiorata': 'The work includes the scraping of the affected surface'
  },
  fr: {
    'Il lavoro prevede': 'Le travail comprend',
    'Mascheratura pavimenti, mobilia e serramenti': 'Masquage des sols, meubles et cadres',
    'Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita': 'Préparation des murs et plafonds avec élimination de la vieille peinture écaillée et enduits si nécessaire',
    '1 mano di fissativo': '1 couche d\'apprêt',
    'Tinteggiatura pareti e soffitti in due mani': 'Peinture des murs et plafonds en deux couches',
    'Stancil e filettature': 'Pochoirs et filets',
    'Il lavoro prevede lo scrostamento della superficie affiorata': 'Le travail comprend le décapage de la surface apparente'
  },
  es: {
    'Il lavoro prevede': 'El trabajo incluye',
    'Mascheratura pavimenti, mobilia e serramenti': 'Enmascarado de suelos, muebles y marcos',
    'Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita': 'Preparación de paredes y techos con retirada de pintura descamada y enlucidos donde sea necesario',
    '1 mano di fissativo': '1 mano de fijador',
    'Tinteggiatura pareti e soffitti in due mani': 'Pintura de paredes y techos en dos manos',
    'Stancil e filettature': 'Plantillas y fileteados',
    'Il lavoro prevede lo scrostamento della superficie affiorata': 'El trabajo incluye el raspado de la superficie afectada'
  },
  de: {
    'Il lavoro prevede': 'Die Arbeit umfasst',
    'Mascheratura pavimenti, mobilia e serramenti': 'Abdecken von Böden, Möbeln und Rahmen',
    'Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita': 'Vorbereitung von Wänden und Decken mit Entfernung von abblätternder Farbe und erforderlichen Spachtelarbeiten',
    '1 mano di fissativo': '1 Schicht Haftgrund',
    'Tinteggiatura pareti e soffitti in due mani': 'Streichen von Wänden und Decken in zwei Anstrichen',
    'Stancil e filettature': 'Schablonen und Verzierungen',
    'Il lavoro prevede lo scrostamento della superficie affiorata': 'Die Arbeit umfasst das Abkratzen der betroffenen Oberfläche'
  },
  pl: {
    'Il lavoro prevede': 'Prace obejmują',
    'Mascheratura pavimenti, mobilia e serramenti': 'Zabezpieczenie podłóg, mebli i ram',
    'Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita': 'Przygotowanie ścian i sufitów z usunięciem łuszczących się farb i szpachlowaniem tam, gdzie potrzeba',
    '1 mano di fissativo': '1 warstwa podkładu',
    'Tinteggiatura pareti e soffitti in due mani': 'Malowanie ścian i sufitów w dwóch warstwach',
    'Stancil e filettature': 'Szablony i listwy dekoracyjne',
    'Il lavoro prevede lo scrostamento della superficie affiorata': 'Prace obejmują zeskrobanie odsłoniętej powierzchni'
  }
};

const DEFAULT_LANG = 'it';

export const translateLabel = (lang: string | undefined, key: string, replacements?: Record<string, string>) => {
  const l = (lang || DEFAULT_LANG) as keyof typeof LABELS;
  const dict = LABELS[l] || LABELS[DEFAULT_LANG];
  let v = dict[key] || LABELS[DEFAULT_LANG][key] || key;
  if (replacements) {
    Object.keys(replacements).forEach(k => {
      v = v.split(`{${k}}`).join(replacements[k]);
    });
  }
  return v;
};

/**
 * Translate HTML by parsing and replacing text nodes using the PHRASES dictionary.
 * Preserves HTML structure (tags/attributes).
 */
export const translateHtml = (html: string, lang: string | undefined): string => {
  const target = (lang || DEFAULT_LANG) as keyof typeof PHRASES;
  const phraseMap = PHRASES[target] || PHRASES[DEFAULT_LANG];

  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    // SSR fallback: naive replacements
    let out = html;
    Object.keys(phraseMap).forEach(src => {
      const dst = phraseMap[src];
      out = out.split(src).join(dst);
    });
    return out;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    if (!doc || !doc.body) return html;

    const walk = (node: Node) => {
      node.childNodes.forEach(child => {
        if (child.nodeType === Node.TEXT_NODE) {
          let text = child.textContent || '';
          // Replace multiple phrases (longer phrases first)
          const phrases = Object.keys(phraseMap).sort((a, b) => b.length - a.length);
          phrases.forEach(src => {
            const dst = phraseMap[src];
            if (text.includes(src)) {
              text = text.split(src).join(dst);
            }
          });
          child.textContent = text;
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          // skip translation inside <code>, <pre>, <script>, <style>
          const tag = (child as Element).tagName.toLowerCase();
          if (['code', 'pre', 'script', 'style'].includes(tag)) return;
          walk(child);
        }
      });
    };

    const root = doc.body.firstElementChild;
    if (root) walk(root);
    return root ? root.innerHTML : html;
  } catch (e) {
    // fallback naive
    let out = html;
    Object.keys(phraseMap).forEach(src => {
      const dst = phraseMap[src];
      out = out.split(src).join(dst);
    });
    return out;
  }
};