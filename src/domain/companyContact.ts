export interface CompanyContactSource {
  name?: string;
  website?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  vat?: string;
}

const clean = (value?: string | null) => (typeof value === 'string' ? value.trim() : '');

// Joins only the available values; never leaves an isolated separator or empty label.
export function composeContactLine(settings: CompanyContactSource, separator = '  ·  '): string {
  return [clean(settings.email), clean(settings.phone)].filter(Boolean).join(separator);
}

export function companyFooterLines(settings: CompanyContactSource) {
  const website = clean(settings.website).replace(/^https?:\/\//, '');
  return {
    name: clean(settings.name),
    website,
    contacts: composeContactLine(settings),
  };
}

export function companyHeaderLines(settings: CompanyContactSource): string[] {
  const vat = clean(settings.vat);
  return [clean(settings.address), clean(settings.city), vat && `P.IVA: ${vat}`].filter(Boolean) as string[];
}

// Profile is incomplete when the business name or every contact channel is missing.
export function missingCompanyProfile(settings: CompanyContactSource): string[] {
  const missing: string[] = [];
  if (!clean(settings.name)) missing.push('nome azienda');
  if (!clean(settings.email) && !clean(settings.phone)) missing.push('email o telefono');
  return missing;
}
