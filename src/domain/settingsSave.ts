import type { CompanySettings, CustomModule } from '../../types.ts';
import { applyEdits, type SettingsEdits } from './settingsDraft.ts';

/**
 * Typed save commands for settings and reusable modules (#72). Pure: persistence and scheduling are
 * injected, so success is only reported after the local write really completed.
 */
export type SettingsCommand =
  | { type: 'edit-fields'; edits: SettingsEdits }
  | { type: 'replace-modules'; modules: CustomModule[] }
  | { type: 'upsert-template'; template: CustomModule };

export type SaveFailure = 'no-session' | 'not-allowed' | 'storage-full' | 'busy' | 'local-failed';
export type SaveOutcome =
  | { kind: 'saved'; settings: CompanySettings; sync: 'scheduled' | 'offline' }
  | { kind: 'failed'; reason: SaveFailure; message: string };

/** Insert or replace by id: saving the same template twice never creates a duplicate. */
export function upsertTemplate(modules: CustomModule[] | undefined, template: CustomModule): CustomModule[] {
  const list = modules || [];
  return list.some(item => item.id === template.id)
    ? list.map(item => item.id === template.id ? template : item)
    : [...list, template];
}

export function applyCommand(current: CompanySettings, command: SettingsCommand): CompanySettings {
  switch (command.type) {
    case 'edit-fields': return applyEdits(current, command.edits);
    case 'replace-modules': return { ...current, savedModules: command.modules };
    case 'upsert-template': return { ...current, savedModules: upsertTemplate(current.savedModules, command.template) };
  }
}

export interface SaveDeps {
  userId: string | null | undefined;
  online: boolean;
  /** false: a Collaboratore. The server refuses the write, so it must not be kept as saved (#55). */
  allowed?: boolean;
  /** Atomic local write (settings + outbox). Must reject when the write did not complete. */
  stage: (settings: CompanySettings, userId: string) => Promise<void>;
  scheduleSync: (userId: string) => void;
}

const isQuota = (error: unknown) => {
  const e = error as { name?: string; code?: number } | null;
  return e?.name === 'QuotaExceededError' || e?.code === 22;
};

export async function executeSettingsCommand(deps: SaveDeps, current: CompanySettings, command: SettingsCommand): Promise<SaveOutcome> {
  if (!deps.userId) return { kind: 'failed', reason: 'no-session', message: 'Sessione non disponibile. Riprova dopo aver effettuato l’accesso.' };
  if (deps.allowed === false) return { kind: 'failed', reason: 'not-allowed', message: 'Solo il Titolare può cambiare le impostazioni dell’impresa.' };
  const next = applyCommand(current, command);
  try {
    await deps.stage(next, deps.userId);
  } catch (error) {
    return isQuota(error)
      ? { kind: 'failed', reason: 'storage-full', message: 'Spazio del dispositivo esaurito: modifiche non salvate. Libera spazio e riprova.' }
      : { kind: 'failed', reason: 'local-failed', message: 'Salvataggio non riuscito. Le modifiche sono ancora nel modulo.' };
  }
  let sync: 'scheduled' | 'offline' = 'offline';
  if (deps.online) {
    try { deps.scheduleSync(deps.userId); sync = 'scheduled'; } catch { sync = 'offline'; }
  }
  return { kind: 'saved', settings: next, sync };
}

/** Message for a saved outcome: local save and remote sync are reported separately. */
export function saveFeedback(outcome: SaveOutcome): { tone: 'success' | 'error'; message: string } {
  if (outcome.kind === 'failed') return { tone: 'error', message: outcome.message };
  return outcome.sync === 'offline'
    ? { tone: 'success', message: 'Salvato sul dispositivo. Sincronizzazione in attesa di connessione.' }
    : { tone: 'success', message: 'Salvato sul dispositivo. Sincronizzazione in corso.' };
}

/** Serializes saves: a second call while one is running is rejected instead of duplicated. */
export function createSaveGuard() {
  let running = false;
  return async function run(task: () => Promise<SaveOutcome>): Promise<SaveOutcome> {
    if (running) return { kind: 'failed', reason: 'busy', message: 'Salvataggio già in corso.' };
    running = true;
    try { return await task(); } finally { running = false; }
  };
}
