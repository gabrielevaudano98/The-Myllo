// Offline-first price list and templates (#53, #54): the local copy lives in the IndexedDB
// `entities` store, every change is queued in the same transaction (registry pattern), and loading
// refreshes the copy from the server without overwriting queued work. Registered at startup
// (one import in index.tsx) so queued changes replay even if the screen is never opened.
// Concurrent edits of the same price: the last one sent wins (no document depends on it).
import { getOperation, registerOperation, type OutboxOperation } from './registry';
import { cacheEntities, entityKey, listEntities, markEntitySyncedInTx, stageEntity, stageEntityRemoval } from '../localStore';
import { activeWorkspaceId, rowScope } from '../workspace';
import { getPreference, setPreference } from '../preferences';
import { catalogApi, isCatalogUnavailable } from '../remote/catalog';
import { templatesApi } from '../remote/templates';
import type { CatalogItem, QuoteTemplate } from '../../../types';

export const CATALOG_KIND = 'catalogItem';
export const TEMPLATE_KIND = 'quoteTemplate';
export const UPSERT_CATALOG_ITEM = 'upsertCatalogItem';
export const DELETE_CATALOG_ITEM = 'deleteCatalogItem';
export const USE_CATALOG_ITEM = 'useCatalogItem';
export const UPSERT_QUOTE_TEMPLATE = 'upsertQuoteTemplate';
export const DELETE_QUOTE_TEMPLATE = 'deleteQuoteTemplate';

interface UpsertPayload<T> { record: T; workspaceId: string; isNew: boolean }
interface IdPayload { id: string; label?: string }
interface UsePayload { id: string; at: string }

const hasId = (value: unknown): value is string => typeof value === 'string' && !!value;

function upsertOperation<T extends { id: string; name: string; updatedAt: string }>(
  type: string, kind: string, verb: string, save: (record: T, context: { userId: string; workspaceId: string; isNew: boolean }) => Promise<void>,
): OutboxOperation<UpsertPayload<T>, void> {
  return {
    type,
    keys: payload => hasId(payload?.record?.id) && hasId(payload.workspaceId) && typeof payload.record.name === 'string'
      ? [entityKey(kind, payload.record.id)] : null,
    run: (payload, context) => save(payload.record, { userId: context.userId, workspaceId: payload.workspaceId, isNew: payload.isNew === true }),
    ackStores: ['entities'],
    onAcknowledged: (tx, payload) => markEntitySyncedInTx(tx, kind, payload.record.id, payload.record.updatedAt),
    record: payload => ({ kind, id: payload.record.id }),
    label: payload => `${verb}: ${payload.record.name}`,
  };
}
const removalOperation = (type: string, kind: string, label: string, remove: (id: string) => Promise<void>): OutboxOperation<IdPayload, void> => ({
  type,
  keys: payload => hasId(payload?.id) ? [entityKey(kind, payload.id)] : null,
  run: payload => remove(payload.id),
  record: payload => ({ kind, id: payload.id }),
  label: payload => payload.label ? `${label}: ${payload.label}` : label,
});

const useOperation: OutboxOperation<UsePayload, void> = {
  type: USE_CATALOG_ITEM,
  keys: payload => hasId(payload?.id) && typeof payload.at === 'string' ? [entityKey(CATALOG_KIND, payload.id)] : null,
  run: payload => catalogApi.markUsed(payload.id, payload.at),
  label: () => 'Uso di una voce del listino',
};

/** Idempotent: a second import (tests, HMR) does not register twice. */
export function registerCatalogOperations() {
  const operations = [
    upsertOperation<CatalogItem>(UPSERT_CATALOG_ITEM, CATALOG_KIND, 'Voce del listino', (item, context) => catalogApi.save(item, context)),
    removalOperation(DELETE_CATALOG_ITEM, CATALOG_KIND, 'Eliminazione dal listino', catalogApi.remove),
    useOperation,
    upsertOperation<QuoteTemplate>(UPSERT_QUOTE_TEMPLATE, TEMPLATE_KIND, 'Modello', (template, context) => templatesApi.save(template, context)),
    removalOperation(DELETE_QUOTE_TEMPLATE, TEMPLATE_KIND, 'Eliminazione modello', templatesApi.remove),
  ] as OutboxOperation[];
  for (const operation of operations) if (!getOperation(operation.type)) registerOperation(operation);
}
registerCatalogOperations();

// ---- Local writes -----------------------------------------------------------

export async function stageCatalogItem(item: CatalogItem, userId: string, options: { isNew: boolean }): Promise<void> {
  const payload: UpsertPayload<CatalogItem> = { record: item, workspaceId: activeWorkspaceId(userId), isNew: options.isNew };
  await stageEntity({ kind: CATALOG_KIND, id: item.id, value: item }, { type: UPSERT_CATALOG_ITEM, payload }, userId);
}

export async function removeCatalogItem(item: CatalogItem, userId: string): Promise<void> {
  await stageEntityRemoval(CATALOG_KIND, item.id, { type: DELETE_CATALOG_ITEM, payload: { id: item.id, label: item.name } }, userId);
}

/** The entry was copied into a quote: count it (most used first; used entries are not deleted). */
export async function markCatalogItemUsed(item: CatalogItem, userId: string, now: Date = new Date()): Promise<CatalogItem> {
  const at = now.toISOString();
  const next = { ...item, usedCount: (item.usedCount ?? 0) + 1, lastUsedAt: at };
  await stageEntity({ kind: CATALOG_KIND, id: item.id, value: next }, { type: USE_CATALOG_ITEM, payload: { id: item.id, at } }, userId);
  return next;
}

export async function stageQuoteTemplate(template: QuoteTemplate, userId: string, options: { isNew: boolean }): Promise<void> {
  const payload: UpsertPayload<QuoteTemplate> = { record: template, workspaceId: activeWorkspaceId(userId), isNew: options.isNew };
  await stageEntity({ kind: TEMPLATE_KIND, id: template.id, value: template }, { type: UPSERT_QUOTE_TEMPLATE, payload }, userId);
}

export async function removeQuoteTemplate(template: QuoteTemplate, userId: string): Promise<void> {
  await stageEntityRemoval(TEMPLATE_KIND, template.id, { type: DELETE_QUOTE_TEMPLATE, payload: { id: template.id, label: template.name } }, userId);
}

// ---- Loading ----------------------------------------------------------------

export interface Loaded<T> {
  items: T[];
  /**
   * 'ready': the server has the feature (now or last time it answered).
   * 'unavailable': migration 0007 is not applied. 'unknown': never reached the server.
   */
  state: 'ready' | 'unavailable' | 'unknown';
  /** False: showing the device copy. */
  fresh: boolean;
}

const availabilityKey = (userId: string) => `myllo:catalog:${userId}`;

async function load<T extends { id: string; updatedAt: string }>(kind: string, userId: string, fetchRemote: () => Promise<T[]>): Promise<Loaded<T>> {
  const local = async () => (await listEntities<T>(kind, userId)).map(row => row.value);
  try {
    const rows = await fetchRemote();
    setPreference(availabilityKey(userId), 'ready');
    // Rows with queued work keep the local version.
    await cacheEntities<T>(kind, rows.map(value => ({ id: value.id, value, synced: value.updatedAt })), userId, { complete: true });
    return { items: await local(), state: 'ready', fresh: true };
  } catch (error) {
    if (isCatalogUnavailable(error)) {
      setPreference(availabilityKey(userId), 'unavailable');
      return { items: [], state: 'unavailable', fresh: true };
    }
    const known = getPreference(availabilityKey(userId));
    return { items: await local(), state: known === 'ready' ? 'ready' : 'unknown', fresh: false };
  }
}

/** The device copy alone, to start at once while `loadCatalog` asks the server. */
export async function loadLocalCatalog(userId: string): Promise<Loaded<CatalogItem>> {
  if (getPreference(availabilityKey(userId)) !== 'ready') return { items: [], state: 'unknown', fresh: false };
  return { items: (await listEntities<CatalogItem>(CATALOG_KIND, userId)).map(row => row.value), state: 'ready', fresh: false };
}

export const loadCatalog = (userId: string) => load<CatalogItem>(CATALOG_KIND, userId, async () => catalogApi.list(await rowScope(userId)));
export const loadTemplates = (userId: string) => load<QuoteTemplate>(TEMPLATE_KIND, userId, async () => templatesApi.list(await rowScope(userId)));
