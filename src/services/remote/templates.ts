// Data API adapter for quote templates (#54; migration 0007). Same rules as remote/catalog.ts.
import { dataApi } from '../../integrations/neon/client';
import type { RowScope } from '../workspace';
import { deleteRow, remoteFailure, saveRow, type TableClient, type WriteContext } from './catalog';
import { QuoteType, type QuoteTemplate } from '../../../types';

export function createTemplatesApi(client: TableClient) {
  return {
    async list(scope: RowScope): Promise<QuoteTemplate[]> {
      const result = await client.from('quote_templates').select('id, name, quote_type, payload, created_at, updated_at').eq(scope[0], scope[1]);
      if (result.error) throw remoteFailure(result);
      return (result.data ?? []).map(row => ({
        id: String(row.id),
        name: String(row.name ?? ''),
        quoteType: (Object.values(QuoteType) as string[]).includes(String(row.quote_type)) ? row.quote_type as QuoteType : QuoteType.GENERICA,
        content: (row.payload && typeof row.payload === 'object' ? row.payload : { rooms: [] }) as QuoteTemplate['content'],
        createdAt: String(row.created_at ?? ''),
        updatedAt: String(row.updated_at ?? ''),
      }));
    },
    save(template: QuoteTemplate, context: WriteContext): Promise<void> {
      return saveRow(client, 'quote_templates', template.id,
        { name: template.name, quote_type: template.quoteType, payload: template.content }, context);
    },
    remove: (id: string) => deleteRow(client, 'quote_templates', id),
  };
}
export type TemplatesApi = ReturnType<typeof createTemplatesApi>;
export const templatesApi: TemplatesApi = createTemplatesApi(dataApi as unknown as TableClient);
