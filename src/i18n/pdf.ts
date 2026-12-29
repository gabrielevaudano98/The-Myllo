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
import { PRICING_LABELS } from './pricingLabels.ts';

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
    MORE_INFO: 'Altre informazioni',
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
    NOTES: 'Note',
    PAYMENT: 'Pagamento',
    TERMS: 'Condizioni',
    ACCEPTANCE: 'Accettazione',
    ACCEPTANCE_TEXT: 'Per accettazione del preventivo e delle condizioni indicate.',
    PRIVACY_NOTE: '{company} tratta i tuoi dati per preparare e gestire questo preventivo. Puoi leggere l’informativa sulla privacy nella pagina online del preventivo, se hai ricevuto il link, o chiederla a {contact}.',
    SIGN_DATE: 'Data',
    SIGNATURE: 'Firma del cliente',
    BEFORE_AFTER: 'Prima e dopo',
    BEFORE: 'Prima',
    AFTER: 'Dopo',
    TAX_ID: 'C.F./P.IVA',
    VAT: 'P.IVA',
    FISCAL_CODE: 'C.F.',
    PAGE_OF: 'Pagina {page} di {total}',
    WORK_SITE: 'Luogo dei lavori',
    WORK_SITE_NOTES: 'Note sul luogo',
    PROVIDER_NAME_DEFAULT: '',
    ...PRICING_LABELS.it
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
    MORE_INFO: 'Further information',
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
    NOTES: 'Notes',
    PAYMENT: 'Payment',
    TERMS: 'Terms and conditions',
    ACCEPTANCE: 'Acceptance',
    ACCEPTANCE_TEXT: 'I accept this quote and the terms stated above.',
    PRIVACY_NOTE: '{company} processes your data to prepare and manage this quote. You can read the privacy notice on the online page of the quote, if you received the link, or ask {contact} for it.',
    SIGN_DATE: 'Date',
    SIGNATURE: 'Client signature',
    BEFORE_AFTER: 'Before and after',
    BEFORE: 'Before',
    AFTER: 'After',
    TAX_ID: 'Tax ID / VAT',
    VAT: 'VAT',
    FISCAL_CODE: 'Tax code',
    PAGE_OF: 'Page {page} of {total}',
    WORK_SITE: 'Work site',
    WORK_SITE_NOTES: 'Site notes',
    PROVIDER_NAME_DEFAULT: '',
    ...PRICING_LABELS.en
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
    MORE_INFO: 'Autres informations',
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
    NOTES: 'Notes',
    PAYMENT: 'Paiement',
    TERMS: 'Conditions',
    ACCEPTANCE: 'Acceptation',
    ACCEPTANCE_TEXT: 'Bon pour accord sur le devis et les conditions indiquées.',
    PRIVACY_NOTE: '{company} traite vos données pour préparer et gérer ce devis. Vous pouvez lire la notice de confidentialité sur la page en ligne du devis, si vous avez reçu le lien, ou la demander à {contact}.',
    SIGN_DATE: 'Date',
    SIGNATURE: 'Signature du client',
    BEFORE_AFTER: 'Avant et après',
    BEFORE: 'Avant',
    AFTER: 'Après',
    TAX_ID: 'N° fiscal / TVA',
    VAT: 'TVA',
    FISCAL_CODE: 'Code fiscal',
    PAGE_OF: 'Page {page} sur {total}',
    WORK_SITE: 'Adresse du chantier',
    WORK_SITE_NOTES: 'Notes sur le chantier',
    PROVIDER_NAME_DEFAULT: '',
    ...PRICING_LABELS.fr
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
    MORE_INFO: 'Más información',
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
    NOTES: 'Notas',
    PAYMENT: 'Pago',
    TERMS: 'Condiciones',
    ACCEPTANCE: 'Aceptación',
    ACCEPTANCE_TEXT: 'Acepto el presupuesto y las condiciones indicadas.',
    PRIVACY_NOTE: '{company} trata sus datos para preparar y gestionar este presupuesto. Puede leer la información de privacidad en la página en línea del presupuesto, si ha recibido el enlace, o pedirla a {contact}.',
    SIGN_DATE: 'Fecha',
    SIGNATURE: 'Firma del cliente',
    BEFORE_AFTER: 'Antes y después',
    BEFORE: 'Antes',
    AFTER: 'Después',
    TAX_ID: 'NIF / IVA',
    VAT: 'IVA',
    FISCAL_CODE: 'NIF',
    PAGE_OF: 'Página {page} de {total}',
    WORK_SITE: 'Lugar de la obra',
    WORK_SITE_NOTES: 'Notas sobre la obra',
    PROVIDER_NAME_DEFAULT: '',
    ...PRICING_LABELS.es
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
    MORE_INFO: 'Weitere Informationen',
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
    NOTES: 'Anmerkungen',
    PAYMENT: 'Zahlung',
    TERMS: 'Bedingungen',
    ACCEPTANCE: 'Auftragsbestätigung',
    ACCEPTANCE_TEXT: 'Ich nehme das Angebot und die genannten Bedingungen an.',
    PRIVACY_NOTE: '{company} verarbeitet Ihre Daten, um dieses Angebot zu erstellen und zu verwalten. Die Datenschutzhinweise finden Sie auf der Online-Seite des Angebots, falls Sie den Link erhalten haben, oder auf Anfrage bei {contact}.',
    SIGN_DATE: 'Datum',
    SIGNATURE: 'Unterschrift des Kunden',
    BEFORE_AFTER: 'Vorher und nachher',
    BEFORE: 'Vorher',
    AFTER: 'Nachher',
    TAX_ID: 'Steuer-Nr. / USt-IdNr.',
    VAT: 'USt-IdNr.',
    FISCAL_CODE: 'Steuer-Nr.',
    PAGE_OF: 'Seite {page} von {total}',
    WORK_SITE: 'Ort der Arbeiten',
    WORK_SITE_NOTES: 'Hinweise zum Arbeitsort',
    PROVIDER_NAME_DEFAULT: '',
    ...PRICING_LABELS.de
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
    MORE_INFO: 'Dodatkowe informacje',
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
    NOTES: 'Uwagi',
    PAYMENT: 'Płatność',
    TERMS: 'Warunki',
    ACCEPTANCE: 'Akceptacja',
    ACCEPTANCE_TEXT: 'Akceptuję ofertę i podane warunki.',
    PRIVACY_NOTE: '{company} przetwarza Państwa dane w celu przygotowania i obsługi tej oferty. Informację o prywatności można przeczytać na stronie oferty online, jeśli otrzymali Państwo link, lub uzyskać od {contact}.',
    SIGN_DATE: 'Data',
    SIGNATURE: 'Podpis klienta',
    BEFORE_AFTER: 'Przed i po',
    BEFORE: 'Przed',
    AFTER: 'Po',
    TAX_ID: 'NIP',
    VAT: 'NIP',
    FISCAL_CODE: 'PESEL/NIP',
    PAGE_OF: 'Strona {page} z {total}',
    WORK_SITE: 'Miejsce prac',
    WORK_SITE_NOTES: 'Uwagi o miejscu prac',
    PROVIDER_NAME_DEFAULT: '',
    ...PRICING_LABELS.pl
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