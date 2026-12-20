import { QuoteType, type CompanySettings } from '../../types';

export const DEFAULT_SAVED_MODULES: NonNullable<CompanySettings['savedModules']> = [
  { id: 'myllo-protezioni', title: 'Protezione degli ambienti', appliesTo: [QuoteType.INTERNI],
    content: '<p>Copertura di pavimenti e arredi. Mascheratura di battiscopa, prese e serramenti.</p>' },
  { id: 'myllo-rasatura', title: 'Ripristino e rasatura',
    content: '<p>Rimozione delle parti incoerenti, stuccatura e rasatura delle superfici indicate nel sopralluogo.</p>' },
  { id: 'myllo-pittura', title: 'Tinteggiatura di pareti e soffitti', appliesTo: [QuoteType.INTERNI],
    content: '<p>Preparazione del fondo e applicazione di due mani di idropittura nel colore concordato.</p>' },
  { id: 'myllo-decorazione', title: 'Finitura decorativa', appliesTo: [QuoteType.INTERNI, QuoteType.GENERICA],
    content: '<p>Preparazione del campione e applicazione della finitura sulle pareti indicate dopo approvazione del cliente.</p>' },
  { id: 'myllo-esterni', title: 'Tinteggiatura della facciata', appliesTo: [QuoteType.ESTERNI],
    content: '<p>Pulizia del supporto e applicazione di fondo e pittura per esterni sulle superfici concordate.</p>' }
];
export const DEFAULT_SETTINGS: CompanySettings = {
  name: '', address: '', city: '', vat: '', cf: '', email: '', phone: '',
  website: '', disclaimer: '', footnote: '', savedModules: DEFAULT_SAVED_MODULES, pdfLanguage: 'it'
};
