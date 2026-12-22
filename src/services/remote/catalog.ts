// Data API adapter for the price list (#53; migration 0007). Reads and writes are plain table
// requests under RLS; «usato» goes through myllo_catalog_mark_used. Errors are thrown with the HTTP
// status so offline.ts can classify them (domain/syncRetry).
import { dataApi } from '../../integrations/neon/client';
import { insertWorkspace, personalWorkspaceId, type RowScope } from '../workspace';
import type { CatalogItem, CatalogUnit } from '../../../types';

type Row = Record<string, unknown>;
export interface RemoteResult<T = unknown> { data: T | null; error: unknown; status?: number }
/** Minimal PostgREST-style builder (the Neon Data API client, or a test double). */
export interface TableQuery extends PromiseLike<RemoteResult<Row[]>> {
  select(columns?: string): TableQuery;
  insert(value: Row): TableQuery;
  update(value: Row): TableQuery;
  delete(): TableQuery;
  eq(column: string, value: unknown): TableQuery;
}
export interface TableClient {
  from(table: string): TableQuery;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<RemoteResult>;
}

/** Table or function missing: the server does not have 0007 yet. */
export const isCatalogUnavailable = (error: unknown) =>
  ['PGRST202', 'PGRST205', '42P01', '42883'].includes(String((error as { code?: unknown } | null)?.code));

export function remoteFailure(result: RemoteResult) {
  const { error, status } = result;
  if (typeof status !== 'number' || status < 100 || status > 599) return error;
  return { ...(error && typeof error === 'object' ? error : { message: String(error) }), status };
}

export interface WriteContext {
  userId: string;
  /** Workspace the record belongs to, captured when the change was made on the device. */
  workspaceId: string;
  isNew: boolean;
}

/**
 * Create or edit one row of a workspace table. Never an upsert: its insert check would refuse a
 * collaborator editing another member's row. A row deleted elsewhere stays deleted.
 */
export async function saveRow(client: TableClient, table: string, id: string, columns: Row, context: WriteContext): Promise<void> {
  if (context.isNew) {
    const scope: RowScope = context.workspaceId === personalWorkspaceId(context.userId) ? ['user_id', context.userId] : ['workspace_id', context.workspaceId];
    const inserted = await client.from(table).insert({ id, user_id: context.userId, ...insertWorkspace(context.userId, scope), ...columns });
    if (!inserted.error) return;
    // Already there: an earlier attempt committed without its answer. Fall through to the update.
    if ((inserted.error as { code?: unknown }).code !== '23505') throw remoteFailure(inserted);
  }
  const updated = await client.from(table).update(columns).eq('id', id).select('id');
  if (updated.error) throw remoteFailure(updated);
  if (!updated.data?.length) await refusedIfVisible(client, table, id);
}

/** 0 rows touched while the row is still readable: the role does not allow it. */
export async function refusedIfVisible(client: TableClient, table: string, id: string): Promise<void> {
  const found = await client.from(table).select('id').eq('id', id);
  if (found.error) throw remoteFailure(found);
  if (found.data?.length) throw { code: '42501', status: 403, message: 'myllo: not allowed' };
}

export async function deleteRow(client: TableClient, table: string, id: string): Promise<void> {
  const deleted = await client.from(table).delete().eq('id', id).select('id');
  if (deleted.error) throw remoteFailure(deleted);
  if (!deleted.data?.length) await refusedIfVisible(client, table, id);
}

const toItem = (row: Row): CatalogItem => ({
  id: String(row.id),
  name: String(row.name ?? ''),
  category: String(row.category ?? 'altro'),
  unit: String(row.unit) as CatalogUnit,
  priceCents: Number(row.price_cents) || 0,
  ...(row.cost_cents == null ? {} : { costCents: Number(row.cost_cents) }),
  ...(row.notes ? { notes: String(row.notes) } : {}),
  active: row.active !== false,
  ...(Number(row.used_count) ? { usedCount: Number(row.used_count) } : {}),
  ...(row.last_used_at ? { lastUsedAt: String(row.last_used_at) } : {}),
  createdAt: String(row.created_at ?? ''),
  updatedAt: String(row.updated_at ?? ''),
});

export function createCatalogApi(client: TableClient) {
  return {
    async list(scope: RowScope): Promise<CatalogItem[]> {
      const result = await client.from('catalog_items')
        .select('id, name, category, unit, price_cents, cost_cents, notes, active, used_count, last_used_at, created_at, updated_at')
        .eq(scope[0], scope[1]);
      if (result.error) throw remoteFailure(result);
      return (result.data ?? []).map(toItem);
    },
    save(item: CatalogItem, context: WriteContext): Promise<void> {
      return saveRow(client, 'catalog_items', item.id, {
        name: item.name, category: item.category, unit: item.unit, price_cents: item.priceCents,
        cost_cents: item.costCents ?? null, notes: item.notes ?? '', active: item.active,
      }, context);
    },
    remove: (id: string) => deleteRow(client, 'catalog_items', id),
    async markUsed(id: string, at: string): Promise<void> {
      const result = await client.rpc('myllo_catalog_mark_used', { p_id: id, p_at: at });
      if (result.error) throw remoteFailure(result);
    },
  };
}
export type CatalogApi = ReturnType<typeof createCatalogApi>;
export const catalogApi: CatalogApi = createCatalogApi(dataApi as unknown as TableClient);
