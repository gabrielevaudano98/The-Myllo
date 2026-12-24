// Data API adapter for cantieri (#62 C2; migration 0016). Same rules as remote/catalog.ts: plain table
// requests under RLS, never an upsert, errors thrown with the HTTP status for offline.ts.
import { dataApi } from '../../integrations/neon/client';
import type { RowScope } from '../workspace';
import { deleteRow, remoteFailure, saveRow, type TableClient, type WriteContext } from './catalog';
import type { Cantiere } from '../../../types';

type Row = Record<string, unknown>;
const opt = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

export const toCantiere = (row: Row): Cantiere => {
  const site: Cantiere = {
    id: String(row.id), clientId: String(row.client_id ?? ''), name: String(row.name ?? ''), address: String(row.address ?? ''),
    status: row.status === 'archived' ? 'archived' : 'active',
    createdAt: String(row.created_at ?? ''), updatedAt: String(row.updated_at ?? ''),
  };
  for (const key of ['zip', 'city', 'province', 'notes'] as const) { const value = opt(row[key]); if (value) site[key] = value; }
  return site;
};

export function createWorkSitesApi(client: TableClient) {
  return {
    async list(scope: RowScope): Promise<Cantiere[]> {
      const result = await client.from('work_sites')
        .select('id, client_id, name, address, zip, city, province, notes, status, created_at, updated_at').eq(scope[0], scope[1]);
      if (result.error) throw remoteFailure(result);
      return (result.data ?? []).map(toCantiere);
    },
    save(site: Cantiere, context: WriteContext): Promise<void> {
      return saveRow(client, 'work_sites', site.id, {
        ...(context.isNew ? { client_id: site.clientId } : {}),
        name: site.name, address: site.address, zip: site.zip ?? '', city: site.city ?? '', province: site.province ?? '',
        notes: site.notes ?? '', status: site.status,
      }, context);
    },
    remove: (id: string) => deleteRow(client, 'work_sites', id),
  };
}
export type WorkSitesApi = ReturnType<typeof createWorkSitesApi>;
export const workSitesApi: WorkSitesApi = createWorkSitesApi(dataApi as unknown as TableClient);
