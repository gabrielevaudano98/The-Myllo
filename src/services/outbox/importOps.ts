// Staging of an import (#65). No new operation kind: it queues the same createClient/updateClient
// entries as the customer form (old builds replay them), all in ONE transaction.
import { stageClientBatch, scheduleSync } from '../offline';
import type { ClientChange } from '../../domain/clientImport';

export async function stageClientImport(changes: ClientChange[], userId: string): Promise<void> {
  await stageClientBatch(changes, userId);
  if (!changes.length) return;
  // The open workspace keeps its own copy of the list: ask it to reload from the device.
  globalThis.window?.dispatchEvent(new Event('myllo:records-changed'));
  if (globalThis.navigator?.onLine) scheduleSync(userId);
}
