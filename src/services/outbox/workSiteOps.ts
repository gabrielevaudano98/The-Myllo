// Offline-first cantieri (#62 C2): the local copy lives in the IndexedDB `entities` store and every
// change is queued in the same transaction (registry pattern, like catalogOps). Registered from
// Workspace.tsx so queued changes replay even if the screen is never opened. Last write wins: a
// cantiere is not a document (quotes keep their own address snapshot).
import { getOperation, registerOperation, type OutboxOperation } from './registry';
import { cacheEntities, entityKey, listEntities, markEntitySyncedInTx, stageEntity, stageEntityRemoval } from '../localStore';
import { activeWorkspaceId, rowScope } from '../workspace';
import { getPreference, setPreference } from '../preferences';
import { isCatalogUnavailable } from '../remote/catalog';
import { workSitesApi } from '../remote/workSites';
import { siteTitle } from '../../domain/workSites';
import type { Cantiere } from '../../../types';

export const SITE_KIND = 'workSite';
export const UPSERT_WORK_SITE = 'upsertWorkSite';
export const DELETE_WORK_SITE = 'deleteWorkSite';

interface UpsertPayload { record: Cantiere; workspaceId: string; isNew: boolean }
interface IdPayload { id: string; label?: string }
const hasId = (value: unknown): value is string => typeof value === 'string' && !!value;

const upsert: OutboxOperation<UpsertPayload, void> = {
  type: UPSERT_WORK_SITE,
  keys: payload => hasId(payload?.record?.id) && hasId(payload.record.clientId) && hasId(payload.workspaceId)
    ? [entityKey(SITE_KIND, payload.record.id)] : null,
  run: (payload, context) => workSitesApi.save(payload.record, { userId: context.userId, workspaceId: payload.workspaceId, isNew: payload.isNew === true }),
  ackStores: ['entities'],
  onAcknowledged: (tx, payload) => markEntitySyncedInTx(tx, SITE_KIND, payload.record.id, payload.record.updatedAt),
  record: payload => ({ kind: SITE_KIND, id: payload.record.id }),
  label: payload => `Cantiere: ${siteTitle(payload.record)}`,
};
const removal: OutboxOperation<IdPayload, void> = {
  type: DELETE_WORK_SITE,
  keys: payload => hasId(payload?.id) ? [entityKey(SITE_KIND, payload.id)] : null,
  run: payload => workSitesApi.remove(payload.id),
  record: payload => ({ kind: SITE_KIND, id: payload.id }),
  label: payload => payload.label ? `Eliminazione cantiere: ${payload.label}` : 'Eliminazione cantiere',
};

/** Idempotent: a second import (tests, HMR) does not register twice. */
export function registerWorkSiteOperations() {
  for (const operation of [upsert, removal] as OutboxOperation[]) if (!getOperation(operation.type)) registerOperation(operation);
}
registerWorkSiteOperations();

export async function stageWorkSite(site: Cantiere, userId: string, options: { isNew: boolean }): Promise<void> {
  const payload: UpsertPayload = { record: site, workspaceId: activeWorkspaceId(userId), isNew: options.isNew };
  await stageEntity({ kind: SITE_KIND, id: site.id, value: site, parent: site.clientId }, { type: UPSERT_WORK_SITE, payload }, userId);
}

export async function removeWorkSite(site: Cantiere, userId: string): Promise<void> {
  await stageEntityRemoval(SITE_KIND, site.id, { type: DELETE_WORK_SITE, payload: { id: site.id, label: siteTitle(site) } }, userId);
}

export interface LoadedSites {
  items: Cantiere[];
  /** 'unavailable': migration 0016 not applied. 'unknown': never reached the server. */
  state: 'ready' | 'unavailable' | 'unknown';
  fresh: boolean;
}

const availabilityKey = (userId: string) => `myllo:sites:${userId}`;
const local = async (userId: string) => (await listEntities<Cantiere>(SITE_KIND, userId)).map(row => row.value);

/** The device copy alone, to show at once while `loadWorkSites` asks the server. */
export async function loadLocalWorkSites(userId: string): Promise<LoadedSites> {
  const known = getPreference(availabilityKey(userId));
  if (known === 'unavailable') return { items: [], state: 'unavailable', fresh: false };
  return { items: await local(userId), state: known === 'ready' ? 'ready' : 'unknown', fresh: false };
}

/** Server rows refresh the device copy; rows with queued work keep the local version. */
export async function loadWorkSites(userId: string): Promise<LoadedSites> {
  try {
    const rows = await workSitesApi.list(await rowScope(userId));
    setPreference(availabilityKey(userId), 'ready');
    await cacheEntities<Cantiere>(SITE_KIND, rows.map(value => ({ id: value.id, value, parent: value.clientId, synced: value.updatedAt })), userId, { complete: true });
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
