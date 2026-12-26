import type { CompanySettings } from '../../types';
import { normalizePdfStyle, samePdfStyle } from './pdfStyle.ts';

export const EDITABLE_SETTINGS_KEYS = ['name', 'address', 'city', 'vat', 'cf', 'email', 'phone', 'website', 'disclaimer', 'footnote', 'logo', 'replyTo', 'pricingDefaults', 'pdfStyle', 'crm', 'notes'] as const;
export type SettingsEdits = Partial<Pick<CompanySettings, typeof EDITABLE_SETTINGS_KEYS[number]>>;

/** Keep only edits that differ from the baseline (dirty-field tracking). */
export function pruneEdits(baseline: CompanySettings, edits: SettingsEdits): SettingsEdits {
  const result: SettingsEdits = {};
  for (const key of EDITABLE_SETTINGS_KEYS) {
    if (!(key in edits)) continue;
    if (key === 'logo') {
      // The logo is an object: compare by content, and null means «removed».
      const next = edits.logo ?? null;
      if ((next?.dataUrl ?? null) !== (baseline.logo?.dataUrl ?? null)) result.logo = next;
      continue;
    }
    if (key === 'pricingDefaults') {
      // «Documento e condizioni» (0.0.4): an object compared by content; undefined means «none».
      const next = edits.pricingDefaults;
      if (JSON.stringify(next ?? null) !== JSON.stringify(baseline.pricingDefaults ?? null)) result.pricingDefaults = next;
      continue;
    }
    if (key === 'pdfStyle') {
      // «Aspetto del PDF»: no saved style and the default one are the same document.
      const next = normalizePdfStyle(edits.pdfStyle);
      if (!samePdfStyle(next, normalizePdfStyle(baseline.pdfStyle))) result.pdfStyle = next;
      continue;
    }
    if (key === 'crm' || key === 'notes') {
      if ((edits[key] ?? true) !== (baseline[key] ?? true)) result[key] = edits[key] ?? true;
      continue;
    }
    const value = edits[key] ?? '';
    if (value !== (baseline[key] ?? '')) (result as Record<string, unknown>)[key] = value;
  }
  return result;
}

/** Apply only modified fields over the latest saved settings; other fields (e.g. savedModules) are never overwritten. */
export function applyEdits(current: CompanySettings, edits: SettingsEdits): CompanySettings {
  return { ...current, ...pruneEdits(current, edits) };
}

/** Per-account in-memory drafts. Not persisted: no document data in localStorage. */
export function createDraftStore() {
  const drafts = new Map<string, SettingsEdits>();
  return {
    get: (accountId: string): SettingsEdits => drafts.get(accountId) ?? {},
    set(accountId: string, edits: SettingsEdits) {
      if (Object.keys(edits).length) drafts.set(accountId, { ...edits }); else drafts.delete(accountId);
    },
    discard: (accountId: string) => { drafts.delete(accountId); },
  };
}
