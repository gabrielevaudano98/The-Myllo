// Explicit outcome of a local save, passed from the persistence layer up to the form.
// A form must show success only for `ok: true`, and only after the local commit.

export type SaveOutcome =
  | { ok: true; /** Saved on the device; the server copy follows when the network returns. */ syncPending: boolean }
  | { ok: false; message: string };

export const LOCAL_SAVE_FAILED = 'Salvataggio sul dispositivo non riuscito. I dati restano nel modulo: riprova.';

export const saveFailed = (message = LOCAL_SAVE_FAILED): SaveOutcome => ({ ok: false, message });

/** Normalises legacy callback results: only an explicit success counts as saved. */
export function toSaveOutcome(value: unknown, online: boolean): SaveOutcome {
  if (value && typeof value === 'object' && 'ok' in value) {
    const outcome = value as SaveOutcome;
    return outcome.ok ? { ok: true, syncPending: Boolean(outcome.syncPending) } : saveFailed(outcome.message || LOCAL_SAVE_FAILED);
  }
  return value === true ? { ok: true, syncPending: !online } : saveFailed();
}

/** Awaits the local commit; a rejection or `false` is a failure, never a success. */
export async function commitLocal(persist: () => unknown | Promise<unknown>, online: boolean): Promise<SaveOutcome> {
  try {
    return toSaveOutcome(await persist(), online);
  } catch {
    return saveFailed();
  }
}

export function roomSavedMessage(outcome: Extract<SaveOutcome, { ok: true }>): string {
  return outcome.syncPending
    ? 'Stanza salvata sul dispositivo. Sarà sincronizzata quando torni online.'
    : 'Stanza salvata sul dispositivo.';
}
