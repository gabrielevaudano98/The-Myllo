import type { SettingsEdits } from './settingsDraft.ts';
import { resolveQrTarget } from './qrTarget.ts';
import { logoError } from './companyLogo.ts';

export type SettingsErrors = Partial<Record<keyof SettingsEdits, string>>;
export const COMPANY_KEYS = ['name', 'address', 'city', 'vat', 'cf', 'email', 'phone', 'logo'] as const;
export const PDF_KEYS = ['website', 'disclaimer', 'footnote'] as const;
/** 0.0.4: «Documento e condizioni» and «Invio email». */
export const TERMS_KEYS = ['pricingDefaults'] as const;
export const EMAIL_KEYS = ['replyTo'] as const;
export type SettingsSection = 'company' | 'pdf' | 'terms' | 'email';
export const SECTION_KEYS: Record<SettingsSection, readonly (keyof SettingsEdits)[]> = { company: COMPANY_KEYS, pdf: PDF_KEYS, terms: TERMS_KEYS, email: EMAIL_KEYS };

const text = (value?: string) => (value ?? '').trim();

/** Inline validation of the values the user can see; empty optional fields are always valid. */
export function validateSettings(values: SettingsEdits): SettingsErrors {
  const errors: SettingsErrors = {};
  if ('name' in values && !text(values.name)) errors.name = 'Inserisci la ragione sociale: compare in cima ai preventivi.';
  const email = text(values.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Email non valida: controlla la chiocciola e il dominio.';
  const vat = text(values.vat).replace(/[\s.]/g, '').replace(/^IT/i, '');
  if (vat && !/^\d{11}$/.test(vat)) errors.vat = 'La partita IVA ha 11 cifre, ad esempio 01234567890.';
  const cf = text(values.cf).replace(/\s/g, '');
  if (cf && !/^(\d{11}|[A-Za-z0-9]{16})$/.test(cf)) errors.cf = 'Il codice fiscale ha 16 caratteri (11 cifre per le società).';
  const phone = text(values.phone);
  if (phone && (!/^[+\d][\d\s./()-]*$/.test(phone) || phone.replace(/\D/g, '').length < 6)) errors.phone = 'Telefono non valido: usa solo cifre, spazi e +, ad esempio +39 333 1234567.';
  if ('logo' in values) { const message = logoError(values.logo); if (message) errors.logo = message; }
  const replyTo = text(values.replyTo);
  if (replyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(replyTo)) errors.replyTo = 'Email non valida: controlla la chiocciola e il dominio.';
  const terms = values.pricingDefaults;
  if (terms) {
    const days = terms.validityDays;
    const deposit = terms.payment?.depositPct;
    const rate = terms.vat.mode === 'rate' ? terms.vat.ratePct : undefined;
    if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 3650)) errors.pricingDefaults = 'La validità va da 1 a 3650 giorni.';
    else if (deposit !== undefined && (!(deposit >= 0) || deposit > 100)) errors.pricingDefaults = 'L’acconto va da 0 a 100%.';
    else if (rate !== undefined && (!(rate > 0) || rate >= 100)) errors.pricingDefaults = 'Scegli un’aliquota IVA valida.';
  }
  const website = text(values.website);
  if (website) {
    const target = resolveQrTarget(website);
    if (!target.ok) errors.website = target.message;
  }
  return errors;
}

export function sectionErrors(section: SettingsSection, values: SettingsEdits): SettingsErrors {
  const all = validateSettings(values);
  const result: SettingsErrors = {};
  for (const key of SECTION_KEYS[section]) if (all[key]) result[key] = all[key];
  return result;
}

/** Edits belonging to one section only: other sections keep their own draft. */
export function sectionEdits(section: SettingsSection, edits: SettingsEdits): SettingsEdits {
  const result: SettingsEdits = {};
  for (const key of SECTION_KEYS[section]) if (key in edits) (result as Record<string, unknown>)[key] = edits[key];
  return result;
}
