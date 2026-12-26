// Data API adapter for the notes about a customer (migration 0017). Same rules as remote/workSites.ts.
import { dataApi } from '../../integrations/neon/client';
import type { RowScope } from '../workspace';
import { deleteRow, remoteFailure, saveRow, type TableClient, type WriteContext } from './catalog';
import type { ClientNote } from '../../../types';
import { isNoteKind } from '../../domain/clientNotes';

type Row = Record<string, unknown>;

export const toClientNote = (row: Row): ClientNote => ({
  id: String(row.id), clientId: String(row.client_id ?? ''), kind: isNoteKind(row.kind) ? row.kind : 'text',
  text: String(row.body ?? ''), position: Number(row.sort_order) || 0,
  ...(row.due_on ? { dueOn: String(row.due_on).slice(0, 10) } : {}),
  ...(row.done_at ? { doneAt: new Date(String(row.done_at)).toISOString() } : {}),
  createdAt: String(row.created_at ?? ''), updatedAt: String(row.updated_at ?? ''),
});

export function createClientNotesApi(client: TableClient) {
  return {
    async list(scope: RowScope): Promise<ClientNote[]> {
      const result = await client.from('client_notes').select('id, client_id, kind, body, sort_order, due_on, done_at, created_at, updated_at').eq(scope[0], scope[1]);
      if (result.error) throw remoteFailure(result);
      return (result.data ?? []).map(toClientNote);
    },
    save(note: ClientNote, context: WriteContext): Promise<void> {
      return saveRow(client, 'client_notes', note.id, {
        ...(context.isNew ? { client_id: note.clientId } : {}),
        kind: note.kind, body: note.text, sort_order: note.position, due_on: note.dueOn ?? null, done_at: note.doneAt ?? null,
      }, context);
    },
    remove: (id: string) => deleteRow(client, 'client_notes', id),
  };
}
export type ClientNotesApi = ReturnType<typeof createClientNotesApi>;
export const clientNotesApi: ClientNotesApi = createClientNotesApi(dataApi as unknown as TableClient);
