import type { CompanySettings } from '../types';

export const DEFAULT_SAVED_MODULES: NonNullable<CompanySettings['savedModules']> = [];
export const DEFAULT_SETTINGS: CompanySettings = {
  name: '', address: '', city: '', vat: '', cf: '', email: '', phone: '',
  website: '', disclaimer: '', footnote: '', savedModules: [], pdfLanguage: 'it'
};
