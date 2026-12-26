// Offline-first notes about a customer (migration 0017): device copy in the IndexedDB `entities` store,
// changes queued in the same transaction, like workSiteOps. Last write wins.
import { getOperation, registerOperation, type OutboxOperation } from './registry';
import { cacheEntities, entityKey, listEntities, markEntitySyncedInTx, stageEntity, stageEntityRemoval } from '../localStore';
import { activeWorkspaceId, rowScope } from '../workspace';
import { getPreference, setPreference } from '../preferences';
import { isCatalogUnavailable } from '../remote/catalog';
import { clientNotesApi } from '../remote/clientNotes';
import { SITE_KIND } from './workSiteOps';
import type { ClientNote } from '../../../types';

export const NOTE_KIND = 'clientNote';
export const UPSERT_CLIENT_NOTE = 'upsertClientNote';
export const DELETE_CLIENT_NOTE = 'deleteClientNote';

const shortNote = (note: Pick<ClientNote, 'text'>) => note.text.length > 60 ? note.text.slice(0, 59).trimEnd() + '…' : note.text;

interface UpsertPayload { record: ClientNote; workspaceId: string; isNew: boolean }
interface IdPayload { id: string; label?: string }
const hasId = (value: unknown): value is string => typeof value === 'string' && !!value;

const upsert: OutboxOperation<UpsertPayload, void> = {
  type: UPSERT_CLIENT_NOTE,
  keys: payload => hasId(payload?.record?.id) && hasId(payload.record.clientId) && hasId(payload.workspaceId)
    // After what the note is about, which may still be waiting in the queue.
    ? [entityKey(NOTE_KIND, payload.record.id), `client:${payload.record.clientId}`,
      ...(payload.record.siteId ? [entityKey(SITE_KIND, payload.record.siteId)] : []), ...(payload.record.quoteId ? [`quote:${payload.record.quoteId}`] : [])] : null,
  run: (payload, context) => clientNotesApi.save(payload.record, { userId: context.userId, workspaceId: payload.workspaceId, isNew: payload.isNew === true }),
  ackStores: ['entities'],
  onAcknowledged: (tx, payload) => markEntitySyncedInTx(tx, NOTE_KIND, payload.record.id, payload.record.updatedAt),
  record: payload => ({ kind: NOTE_KIND, id: payload.record.id }),
  label: payload => payload.record.text.trim() ? `Nota: ${shortNote(payload.record)}` : 'Note',
};
const removal: OutboxOperation<IdPayload, void> = {
  type: DELETE_CLIENT_NOTE,
  keys: payload => hasId(payload?.id) ? [entityKey(NOTE_KIND, payload.id)] : null,
  run: payload => clientNotesApi.remove(payload.id),
  record: payload => ({ kind: NOTE_KIND, id: payload.id }),
  label: payload => payload.label ? `Eliminazione nota: ${payload.label}` : 'Eliminazione nota',
};

/** Idempotent: a second import (tests, HMR) does not register twice. */
export function registerClientNoteOperations() {
  for (const operation of [upsert, removal] as OutboxOperation[]) if (!getOperation(operation.type)) registerOperation(operation);
}
registerClientNoteOperations();

export async function stageClientNote(note: ClientNote, userId: string, options: { isNew: boolean }): Promise<void> {
  const payload: UpsertPayload = { record: note, workspaceId: activeWorkspaceId(userId), isNew: options.isNew };
  await stageEntity({ kind: NOTE_KIND, id: note.id, value: note, parent: note.clientId }, { type: UPSERT_CLIENT_NOTE, payload }, userId);
}

export async function removeClientNote(note: ClientNote, userId: string): Promise<void> {
  await stageEntityRemoval(NOTE_KIND, note.id, { type: DELETE_CLIENT_NOTE, payload: { id: note.id, label: shortNote(note) } }, userId);
}

export interface LoadedNotes {
  items: ClientNote[];
  /** 'unavailable': migration 0017 not applied. 'unknown': never reached the server. */
  state: 'ready' | 'unavailable' | 'unknown';
  fresh: boolean;
}

const availabilityKey = (userId: string) => `myllo:notes:${userId}`;
const local = async (userId: string) => (await listEntities<ClientNote>(NOTE_KIND, userId)).map(row => row.value);

/** The device copy alone, to show at once while `loadClientNotes` asks the server. */
export async function loadLocalClientNotes(userId: string): Promise<LoadedNotes> {
  const known = getPreference(availabilityKey(userId));
  if (known === 'unavailable') return { items: [], state: 'unavailable', fresh: false };
  return { items: await local(userId), state: known === 'ready' ? 'ready' : 'unknown', fresh: false };
}

/** Server rows refresh the device copy; rows with queued work keep the local version. */
export async function loadClientNotes(userId: string): Promise<LoadedNotes> {
  try {
    const rows = await clientNotesApi.list(await rowScope(userId));
    setPreference(availabilityKey(userId), 'ready');
    await cacheEntities<ClientNote>(NOTE_KIND, rows.map(value => ({ id: value.id, value, parent: value.clientId, synced: value.updatedAt })), userId, { complete: true });
    return { items: await local(userId), state: 'ready', fresh: true };
  } catch (error) {
    if (isCatalogUnavailable(error)) {
      setPreference(availabilityKey(userId), 'unavailable');
      return { items: [], state: 'unavailable', fresh: true };
    }
    const known = getPreference(availabilityKey(userId));
    return { items: await local(userId), state: known === 'ready' ? 'ready' : 'unknown', fresh: false };
  }
}
