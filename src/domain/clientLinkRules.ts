// What must be in place before a customer link can be created (legal phase 1). Pure. The database checks the
// same rules again when the link is stored (migration 0013).
import type { CompanySettings, Quote } from '../../types.ts';

/** Version of src/legal/dataAgreement.ts: kept here so the text loads only when it is shown. */
export const AGREEMENT_VERSION = 'dpa-2026-12-bozza-1';

export interface LinkCompany { name: string; address: string; vat: string; email: string }

const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Who the company is, as printed in the privacy notice and in the agreement. */
export const linkCompany = (company: Partial<CompanySettings>): LinkCompany => ({
  name: clean(company.name), address: [clean(company.address), clean(company.city)].filter(Boolean).join(', '), vat: clean(company.vat), email: clean(company.email),
});

export function missingLinkProfile(company: Partial<CompanySettings>): string[] {
  const missing: string[] = [];
  if (!clean(company.name)) missing.push('nome');
  if (!clean(company.address)) missing.push('indirizzo');
  if (!clean(company.vat)) missing.push('partita IVA');
  if (!EMAIL.test(clean(company.email))) missing.push('email');
  return missing;
}

export interface LinkRequirements {
  profile: string[];
  clientKind: boolean;
  agreement: boolean;
}

/** null = nothing missing: the link can be created. */
export function linkRequirements(company: Partial<CompanySettings>, quote: Pick<Quote, 'clientKind'>, agreementAccepted: boolean): LinkRequirements | null {
  const profile = missingLinkProfile(company);
  const clientKind = quote.clientKind !== 'consumer' && quote.clientKind !== 'business';
  return profile.length || clientKind || !agreementAccepted ? { profile, clientKind, agreement: !agreementAccepted } : null;
}
