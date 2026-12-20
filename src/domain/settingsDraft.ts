import type { CompanySettings } from '../../types';

export const EDITABLE_SETTINGS_KEYS = ['name', 'address', 'city', 'vat', 'cf', 'email', 'phone', 'website', 'disclaimer', 'footnote', 'logo'] as const;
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
    const value = edits[key] ?? '';
    if (value !== (baseline[key] ?? '')) result[key] = value;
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
