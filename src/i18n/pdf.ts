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

// Sentence case everywhere (#36/#46): the document hierarchy comes from size and weight, not capitals.
const LABELS: Record<string, Record<string, string>> = {
  it: {
    WALLS: 'Pareti',
    CEILING: 'Soffitto',
    WORK_ITEM: 'Lavorazione',
    PREVENTIVO: 'Preventivo',
    DOCUMENT_NUMBER: 'Numero',
    DATE_LABEL: 'Data',
    SUPPLIER: 'Fornitore',
    CLIENT: 'Cliente',
    SUBJECT: 'Oggetto',
    DESCRIPTION_WORKS: 'Descrizione dei lavori',
    ECONOMIC_DETAIL: 'Dettaglio economico',
    TABLE_DESCR: 'Descrizione',
    TABLE_DETAIL: 'Dettaglio',
    TABLE_UNIT_PRICE: 'Prezzo unitario',
    TABLE_UOM: 'U.M.',
    TABLE_QTY: 'Quantità',
    TABLE_AMOUNT: 'Importo',
    SUMMARY: 'Riepilogo',
    SUBTOTAL: 'Totale imponibile',
    DISCOUNT: 'Sconto',
    NET_TOTAL: 'Totale netto',
    VAT_EXCLUDED: 'Importi IVA esclusa',
    NOTES: 'Note',
    PAYMENT: 'Pagamento',
    TERMS: 'Condizioni',
    ACCEPTANCE: 'Accettazione',
    ACCEPTANCE_TEXT: 'Per accettazione del preventivo e delle condizioni indicate.',
    SIGN_DATE: 'Data',
    SIGNATURE: 'Firma del cliente',
    TAX_ID: 'C.F./P.IVA',
    VAT: 'P.IVA',
    FISCAL_CODE: 'C.F.',
    PAGE_OF: 'Pagina {page} di {total}',
    PROVIDER_NAME_DEFAULT: '',
    LINES_SUBTOTAL: 'Subtotale',
    ROUNDING: 'Arrotondamento',
    TAXABLE: 'Imponibile',
    VAT_RATE: 'IVA {rate}%',
    GROSS_TOTAL: 'Totale IVA inclusa',
    TOTAL: 'Totale',
    VAT_INCLUDED_SHORT: 'IVA {rate}% inclusa',
    VAT_EXCLUDED_SHORT: 'IVA esclusa',
    VAT_FORFETTARIO_SHORT: 'Senza IVA (regime forfettario)',
    VALID_UNTIL: 'Valido fino al',
    VALIDITY: "Validità dell'offerta: {days} giorni, fino al {date}",
    DEPOSIT: 'Acconto alla conferma',
    DEPOSIT_PCT: 'Acconto alla conferma ({pct}%)',
    BALANCE: 'Saldo a fine lavori',
    INSTALMENTS: 'Rate e SAL',
    OPTIONAL_ITEMS: 'Voci facoltative',
    OPTIONAL_NOTE: 'Opzionale: non compreso nel totale',
    UOM_M: 'm',
    UOM_PIECE: 'cad.'
  },
  en: {
    WALLS: 'Walls',
    CEILING: 'Ceiling',
    WORK_ITEM: 'Work item',
    PREVENTIVO: 'Quote',
    DOCUMENT_NUMBER: 'Number',
    DATE_LABEL: 'Date',
    SUPPLIER: 'Supplier',
    CLIENT: 'Client',
    SUBJECT: 'Subject',
    DESCRIPTION_WORKS: 'Description of works',
    ECONOMIC_DETAIL: 'Price breakdown',
    TABLE_DESCR: 'Description',
    TABLE_DETAIL: 'Detail',
    TABLE_UNIT_PRICE: 'Unit price',
    TABLE_UOM: 'Unit',
    TABLE_QTY: 'Quantity',
    TABLE_AMOUNT: 'Amount',
    SUMMARY: 'Summary',
    SUBTOTAL: 'Subtotal',
    DISCOUNT: 'Discount',
    NET_TOTAL: 'Net total',
    VAT_EXCLUDED: 'Amounts exclude VAT',
    NOTES: 'Notes',
    PAYMENT: 'Payment',
    TERMS: 'Terms and conditions',
    ACCEPTANCE: 'Acceptance',
    ACCEPTANCE_TEXT: 'I accept this quote and the terms stated above.',
    SIGN_DATE: 'Date',
    SIGNATURE: 'Client signature',
    TAX_ID: 'Tax ID / VAT',
    VAT: 'VAT',
    FISCAL_CODE: 'Tax code',
    PAGE_OF: 'Page {page} of {total}',
    PROVIDER_NAME_DEFAULT: '',
    LINES_SUBTOTAL: 'Subtotal',
    ROUNDING: 'Rounding',
    TAXABLE: 'Taxable amount',
    VAT_RATE: 'VAT {rate}%',
    GROSS_TOTAL: 'Total incl. VAT',
    TOTAL: 'Total',
    VAT_INCLUDED_SHORT: 'VAT {rate}% included',
    VAT_EXCLUDED_SHORT: 'VAT excluded',
    VAT_FORFETTARIO_SHORT: 'No VAT (flat-rate scheme)',
    VALID_UNTIL: 'Valid until',
    VALIDITY: 'Offer valid for {days} days, until {date}',
    DEPOSIT: 'Deposit on acceptance',
    DEPOSIT_PCT: 'Deposit on acceptance ({pct}%)',
    BALANCE: 'Balance on completion',
    INSTALMENTS: 'Instalments',
    OPTIONAL_ITEMS: 'Optional items',
    OPTIONAL_NOTE: 'Optional: not included in the total',
    UOM_M: 'm',
    UOM_PIECE: 'ea'
  },
  fr: {
    WALLS: 'Murs',
    CEILING: 'Plafond',
    WORK_ITEM: 'Prestation',
    PREVENTIVO: 'Devis',
    DOCUMENT_NUMBER: 'Numéro',
    DATE_LABEL: 'Date',
    SUPPLIER: 'Fournisseur',
    CLIENT: 'Client',
    SUBJECT: 'Objet',
    DESCRIPTION_WORKS: 'Description des travaux',
    ECONOMIC_DETAIL: 'Détail des prix',
    TABLE_DESCR: 'Description',
    TABLE_DETAIL: 'Détail',
    TABLE_UNIT_PRICE: 'Prix unitaire',
    TABLE_UOM: 'Unité',
    TABLE_QTY: 'Quantité',
    TABLE_AMOUNT: 'Montant',
    SUMMARY: 'Récapitulatif',
    SUBTOTAL: 'Sous-total',
    DISCOUNT: 'Remise',
    NET_TOTAL: 'Total net',
    VAT_EXCLUDED: 'Montants hors TVA',
    NOTES: 'Notes',
    PAYMENT: 'Paiement',
    TERMS: 'Conditions',
    ACCEPTANCE: 'Acceptation',
    ACCEPTANCE_TEXT: 'Bon pour accord sur le devis et les conditions indiquées.',
    SIGN_DATE: 'Date',
    SIGNATURE: 'Signature du client',
    TAX_ID: 'N° fiscal / TVA',
    VAT: 'TVA',
    FISCAL_CODE: 'Code fiscal',
    PAGE_OF: 'Page {page} sur {total}',
    PROVIDER_NAME_DEFAULT: '',
    LINES_SUBTOTAL: 'Sous-total',
    ROUNDING: 'Arrondi',
    TAXABLE: 'Montant HT',
    VAT_RATE: 'TVA {rate} %',
    GROSS_TOTAL: 'Total TTC',
    TOTAL: 'Total',
    VAT_INCLUDED_SHORT: 'TVA {rate} % incluse',
    VAT_EXCLUDED_SHORT: 'Hors TVA',
    VAT_FORFETTARIO_SHORT: 'Sans TVA (régime forfaitaire)',
    VALID_UNTIL: "Valable jusqu'au",
    VALIDITY: "Offre valable {days} jours, jusqu'au {date}",
    DEPOSIT: 'Acompte à la commande',
    DEPOSIT_PCT: 'Acompte à la commande ({pct} %)',
    BALANCE: 'Solde à la fin des travaux',
    INSTALMENTS: 'Échéances',
    OPTIONAL_ITEMS: 'Options',
    OPTIONAL_NOTE: 'En option : non compris dans le total',
    UOM_M: 'm',
    UOM_PIECE: 'u.'
  },
  es: {
    WALLS: 'Paredes',
    CEILING: 'Techo',
    WORK_ITEM: 'Trabajo',
    PREVENTIVO: 'Presupuesto',
    DOCUMENT_NUMBER: 'Número',
    DATE_LABEL: 'Fecha',
    SUPPLIER: 'Proveedor',
    CLIENT: 'Cliente',
    SUBJECT: 'Asunto',
    DESCRIPTION_WORKS: 'Descripción de los trabajos',
    ECONOMIC_DETAIL: 'Detalle de precios',
    TABLE_DESCR: 'Descripción',
    TABLE_DETAIL: 'Detalle',
    TABLE_UNIT_PRICE: 'Precio unitario',
    TABLE_UOM: 'Unidad',
    TABLE_QTY: 'Cantidad',
    TABLE_AMOUNT: 'Importe',
    SUMMARY: 'Resumen',
    SUBTOTAL: 'Subtotal',
    DISCOUNT: 'Descuento',
    NET_TOTAL: 'Total neto',
    VAT_EXCLUDED: 'Importes sin IVA',
    NOTES: 'Notas',
    PAYMENT: 'Pago',
    TERMS: 'Condiciones',
    ACCEPTANCE: 'Aceptación',
    ACCEPTANCE_TEXT: 'Acepto el presupuesto y las condiciones indicadas.',
    SIGN_DATE: 'Fecha',
    SIGNATURE: 'Firma del cliente',
    TAX_ID: 'NIF / IVA',
    VAT: 'IVA',
    FISCAL_CODE: 'NIF',
    PAGE_OF: 'Página {page} de {total}',
    PROVIDER_NAME_DEFAULT: '',
    LINES_SUBTOTAL: 'Subtotal',
    ROUNDING: 'Redondeo',
    TAXABLE: 'Base imponible',
    VAT_RATE: 'IVA {rate}%',
    GROSS_TOTAL: 'Total IVA incluido',
    TOTAL: 'Total',
    VAT_INCLUDED_SHORT: 'IVA {rate}% incluido',
    VAT_EXCLUDED_SHORT: 'IVA no incluido',
    VAT_FORFETTARIO_SHORT: 'Sin IVA (régimen simplificado)',
    VALID_UNTIL: 'Válido hasta',
    VALIDITY: 'Oferta válida {days} días, hasta el {date}',
    DEPOSIT: 'Anticipo a la aceptación',
    DEPOSIT_PCT: 'Anticipo a la aceptación ({pct}%)',
    BALANCE: 'Saldo al final de la obra',
    INSTALMENTS: 'Plazos',
    OPTIONAL_ITEMS: 'Partidas opcionales',
    OPTIONAL_NOTE: 'Opcional: no incluido en el total',
    UOM_M: 'm',
    UOM_PIECE: 'ud'
  },
  de: {
    WALLS: 'Wände',
    CEILING: 'Decke',
    WORK_ITEM: 'Leistung',
    PREVENTIVO: 'Angebot',
    DOCUMENT_NUMBER: 'Nummer',
    DATE_LABEL: 'Datum',
    SUPPLIER: 'Anbieter',
    CLIENT: 'Kunde',
    SUBJECT: 'Betreff',
    DESCRIPTION_WORKS: 'Beschreibung der Arbeiten',
    ECONOMIC_DETAIL: 'Preisaufstellung',
    TABLE_DESCR: 'Beschreibung',
    TABLE_DETAIL: 'Detail',
    TABLE_UNIT_PRICE: 'Einzelpreis',
    TABLE_UOM: 'Einh.',
    TABLE_QTY: 'Menge',
    TABLE_AMOUNT: 'Betrag',
    SUMMARY: 'Übersicht',
    SUBTOTAL: 'Zwischensumme',
    DISCOUNT: 'Rabatt',
    NET_TOTAL: 'Nettobetrag',
    VAT_EXCLUDED: 'Beträge zzgl. MwSt.',
    NOTES: 'Anmerkungen',
    PAYMENT: 'Zahlung',
    TERMS: 'Bedingungen',
    ACCEPTANCE: 'Auftragsbestätigung',
    ACCEPTANCE_TEXT: 'Ich nehme das Angebot und die genannten Bedingungen an.',
    SIGN_DATE: 'Datum',
    SIGNATURE: 'Unterschrift des Kunden',
    TAX_ID: 'Steuer-Nr. / USt-IdNr.',
    VAT: 'USt-IdNr.',
    FISCAL_CODE: 'Steuer-Nr.',
    PAGE_OF: 'Seite {page} von {total}',
    PROVIDER_NAME_DEFAULT: '',
    LINES_SUBTOTAL: 'Zwischensumme',
    ROUNDING: 'Rundung',
    TAXABLE: 'Nettobetrag',
    VAT_RATE: 'MwSt. {rate} %',
    GROSS_TOTAL: 'Gesamt inkl. MwSt.',
    TOTAL: 'Gesamt',
    VAT_INCLUDED_SHORT: 'inkl. {rate} % MwSt.',
    VAT_EXCLUDED_SHORT: 'zzgl. MwSt.',
    VAT_FORFETTARIO_SHORT: 'Ohne MwSt. (Pauschalregelung)',
    VALID_UNTIL: 'Gültig bis',
    VALIDITY: 'Angebot gültig {days} Tage, bis {date}',
    DEPOSIT: 'Anzahlung bei Auftrag',
    DEPOSIT_PCT: 'Anzahlung bei Auftrag ({pct} %)',
    BALANCE: 'Restzahlung nach Abschluss',
    INSTALMENTS: 'Raten',
    OPTIONAL_ITEMS: 'Optionale Positionen',
    OPTIONAL_NOTE: 'Optional: nicht im Gesamtbetrag enthalten',
    UOM_M: 'm',
    UOM_PIECE: 'Stk'
  },
  pl: {
    WALLS: 'Ściany',
    CEILING: 'Sufit',
    WORK_ITEM: 'Usługa',
    PREVENTIVO: 'Oferta',
    DOCUMENT_NUMBER: 'Numer',
    DATE_LABEL: 'Data',
    SUPPLIER: 'Dostawca',
    CLIENT: 'Klient',
    SUBJECT: 'Temat',
    DESCRIPTION_WORKS: 'Opis prac',
    ECONOMIC_DETAIL: 'Szczegóły cenowe',
    TABLE_DESCR: 'Opis',
    TABLE_DETAIL: 'Szczegóły',
    TABLE_UNIT_PRICE: 'Cena jedn.',
    TABLE_UOM: 'JM',
    TABLE_QTY: 'Ilość',
    TABLE_AMOUNT: 'Kwota',
    SUMMARY: 'Podsumowanie',
    SUBTOTAL: 'Suma częściowa',
    DISCOUNT: 'Rabat',
    NET_TOTAL: 'Suma netto',
    VAT_EXCLUDED: 'Kwoty bez VAT',
    NOTES: 'Uwagi',
    PAYMENT: 'Płatność',
    TERMS: 'Warunki',
    ACCEPTANCE: 'Akceptacja',
    ACCEPTANCE_TEXT: 'Akceptuję ofertę i podane warunki.',
    SIGN_DATE: 'Data',
    SIGNATURE: 'Podpis klienta',
    TAX_ID: 'NIP',
    VAT: 'NIP',
    FISCAL_CODE: 'PESEL/NIP',
    PAGE_OF: 'Strona {page} z {total}',
    PROVIDER_NAME_DEFAULT: '',
    LINES_SUBTOTAL: 'Suma częściowa',
    ROUNDING: 'Zaokrąglenie',
    TAXABLE: 'Kwota netto',
    VAT_RATE: 'VAT {rate}%',
    GROSS_TOTAL: 'Razem z VAT',
    TOTAL: 'Razem',
    VAT_INCLUDED_SHORT: 'z VAT {rate}%',
    VAT_EXCLUDED_SHORT: 'bez VAT',
    VAT_FORFETTARIO_SHORT: 'Bez VAT (ryczałt)',
    VALID_UNTIL: 'Ważna do',
    VALIDITY: 'Oferta ważna {days} dni, do {date}',
    DEPOSIT: 'Zaliczka przy akceptacji',
    DEPOSIT_PCT: 'Zaliczka przy akceptacji ({pct}%)',
    BALANCE: 'Dopłata po zakończeniu prac',
    INSTALMENTS: 'Raty',
    OPTIONAL_ITEMS: 'Pozycje opcjonalne',
    OPTIONAL_NOTE: 'Opcjonalnie: nie wliczone w sumę',
    UOM_M: 'm',
    UOM_PIECE: 'szt'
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