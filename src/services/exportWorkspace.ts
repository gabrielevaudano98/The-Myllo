// Export of an impresa's data and «Chiudi account» (#63, #65). The server copy is the source; every
// read is limited to the active workspace (rowScope) with a closed list of columns, so no token or
// hash leaves. Each export is recorded with myllo_record_export (0004); deletion is
// myllo_delete_workspace (0012).
import { dataApi } from '../integrations/neon/client';
import { activeWorkspaceId, rowScope, type RowScope } from './workspace';
import { getServerFeatures } from './db';
import { deleteOwnDatabase, pendingCount } from './offline';
import { readCompleteList, type ArchivePageReader } from './archiveContract';
import { toCsv } from '../domain/csv';
import { CLIENT_CSV_HEADERS, clientCsvRow } from '../domain/clientImport';

type Row = Record<string, unknown>;
interface Result { data: unknown; error: unknown; status?: number; count?: number | null }
interface Query extends PromiseLike<Result> {
  select(columns: string, options?: { count: 'exact' }): Query;
  eq(column: string, value: unknown): Query;
  order(column: string): Query;
  range(from: number, to: number): Query;
}
export interface ExportClient {
  from(table: string): Query;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result>;
}

export type ExportKind = 'clients_csv' | 'quotes_csv' | 'full_json';

export interface WorkspaceDump {
  app: 'Myllo';
  formatVersion: 1;
  exportedAt: string;
  settings: unknown;
  clients: { id: string; name: string; address: string; city: string; zip: string; province: string; taxId: string; email: string; phone: string; pdfLanguage: string; createdAt: string; deletedAt?: string }[];
  quotes: { id: string; clientId: string; quoteNumber: string | null; status: string | null; createdAt: string; deletedAt?: string; data: unknown }[];
  catalog: Row[];
  templates: Row[];
  /** Cantieri (#62, 0016); absent when the server does not have them or there are none. */
  workSites?: Row[];
  /** Notes about the customers (0017); absent like the cantieri. */
  clientNotes?: Row[];
}

const code = (error: unknown) => String((error as { code?: unknown } | null)?.code);
const isMissing = (error: unknown) => ['PGRST202', 'PGRST205', '42P01', '42883'].includes(code(error));

/** Defence in depth: even inside a stored document, nothing that looks like a secret goes out. */
const SECRET_KEY = /^(token|token_hash|token_sha256|tokenHash|ip_hmac)$/i;
function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !SECRET_KEY.test(key)).map(([key, item]) => [key, withoutSecrets(item)]));
}

export function createExportApi(client: ExportClient, pageSize = 500) {
  async function readAll(table: string, columns: string, scope: RowScope, order = 'id'): Promise<(Row & { id: string })[]> {
    const page: ArchivePageReader<Row & { id: string }> = (from, to) =>
      client.from(table).select(columns, { count: 'exact' }).eq(scope[0], scope[1]).order(order).range(from, to) as never;
    return readCompleteList(page, pageSize);
  }
  /** A table of a migration the server may not have yet: empty. */
  const optional = (read: Promise<(Row & { id: string })[]>) => read.catch(error => {
    if (isMissing(error)) return [] as (Row & { id: string })[];
    throw error;
  });
  const text = (value: unknown) => value == null ? '' : String(value);

  return {
    async gather(scope: RowScope, options: { trash: boolean; now?: Date }): Promise<WorkspaceDump> {
      const deleted = options.trash ? ', deleted_at' : '';
      const clients = await readAll('clients', `id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language${deleted}`, scope);
      const quotes = await readAll('quotes', `id, client_id, quote_data, quote_number, created_at${deleted}`, scope);
      const settings = await client.from('company_settings').select('settings').eq(scope[0], scope[1]);
      if (settings.error) throw settings.error;
      // Before 0004 there are no workspaces, hence no status, price list or templates to filter.
      const shared = scope[0] === 'workspace_id';
      const statuses = shared ? await optional(readAll('quote_status', 'id:quote_id, status', scope, 'quote_id')) : [];
      const catalog = shared ? await optional(readAll('catalog_items', 'id, name, category, unit, price_cents, cost_cents, notes, active, used_count, last_used_at, created_at, updated_at', scope)) : [];
      const templates = shared ? await optional(readAll('quote_templates', 'id, name, quote_type, payload, created_at, updated_at', scope)) : [];
      const workSites = shared ? await optional(readAll('work_sites', 'id, client_id, name, address, zip, city, province, notes, status, created_at, updated_at', scope)) : [];
      const clientNotes = shared ? await optional(readAll('client_notes', 'id, client_id, site_id, quote_id, kind, body, runs, sort_order, due_on, due_time, assignee, done_at, created_at, updated_at', scope)) : [];
      const status = new Map(statuses.map(row => [row.id, text(row.status)]));
      return withoutSecrets({
        app: 'Myllo',
        formatVersion: 1,
        exportedAt: (options.now ?? new Date()).toISOString(),
        settings: (settings.data as Row[] | null)?.[0]?.settings ?? null,
        clients: clients.map(c => ({
          id: c.id, name: text(c.name), address: text(c.address), city: text(c.city), zip: text(c.zip), province: text(c.province),
          taxId: text(c.tax_id), email: text(c.email), phone: text(c.phone), pdfLanguage: text(c.pdf_language) || 'it', createdAt: text(c.created_at),
          ...(c.deleted_at ? { deletedAt: text(c.deleted_at) } : {}),
        })),
        quotes: quotes.map(q => ({
          id: q.id, clientId: text(q.client_id), quoteNumber: q.quote_number == null ? null : text(q.quote_number), status: status.get(q.id) ?? null,
          createdAt: text(q.created_at), ...(q.deleted_at ? { deletedAt: text(q.deleted_at) } : {}), data: q.quote_data,
        })),
        catalog, templates, ...(workSites.length ? { workSites } : {}), ...(clientNotes.length ? { clientNotes } : {}),
      }) as WorkspaceDump;
    },

    /** Trail of who exported what. Without 0004 (or without any workspace) there is nowhere to write it. */
    async record(scope: RowScope, kind: ExportKind): Promise<void> {
      if (scope[0] !== 'workspace_id') return;
      const result = await client.rpc('myllo_record_export', { p_workspace_id: scope[1], p_kind: kind });
      if (result.error && !isMissing(result.error)) throw result.error;
    },

    async deleteWorkspace(workspaceId: string): Promise<void> {
      const result = await client.rpc('myllo_delete_workspace', { p_workspace_id: workspaceId, p_confirm: CONFIRM_WORD });
      if (result.error) throw new Error(deleteMessage(result.error));
    },
  };
}

export const CONFIRM_WORD = 'ELIMINA';

function deleteMessage(error: unknown): string {
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (isMissing(error)) return 'La chiusura dell’account non è ancora disponibile. Non è stato eliminato nulla.';
  if (message.includes('myllo:not_creator')) return 'Solo chi ha creato l’impresa può chiuderla. Non è stato eliminato nulla.';
  if (code(error) === '42501') return 'Solo il Titolare può chiudere l’account. Non è stato eliminato nulla.';
  return 'Chiusura non riuscita. Controlla la connessione e riprova.';
}

// ---- Files ------------------------------------------------------------------

const live = <T extends { deletedAt?: string }>(rows: readonly T[]) => rows.filter(row => !row.deletedAt);

/** Customers as the importer (and Italian Excel) read them; the trash is left out. */
export const clientsCsv = (dump: WorkspaceDump) => toCsv([CLIENT_CSV_HEADERS, ...live(dump.clients).map(clientCsvRow)]);

const STATUS_LABEL: Record<string, string> = { draft: 'Bozza', sent: 'Inviato', accepted: 'Accettato', rejected: 'Rifiutato' };
const TYPE_LABEL: Record<string, string> = { INTERNI: 'Interni', ESTERNI: 'Esterni', GENERICA: 'Generico' };

export function quotesCsv(dump: WorkspaceDump) {
  const names = new Map(dump.clients.map(c => [c.id, c.name]));
  return toCsv([
    ['Numero', 'Data', 'Cliente', 'Oggetto', 'Tipo', 'Stato', 'Totale (€)'],
    ...live(dump.quotes).map(quote => {
      const data = (quote.data && typeof quote.data === 'object' ? quote.data : {}) as Row;
      const type = String(data.type ?? '');
      return [
        quote.quoteNumber, String(data.date ?? ''), names.get(quote.clientId) ?? '', String(data.subject ?? ''),
        TYPE_LABEL[type] ?? type, quote.status ? STATUS_LABEL[quote.status] ?? quote.status : '',
        typeof data.totalCost === 'number' ? data.totalCost : '',
      ];
    }),
  ], { decimals: 2 });
}

export function exportFile(dump: WorkspaceDump, kind: ExportKind): { filename: string; type: string; text: string } {
  const day = dump.exportedAt.slice(0, 10);
  if (kind === 'clients_csv') return { filename: `myllo-clienti-${day}.csv`, type: 'text/csv;charset=utf-8', text: clientsCsv(dump) };
  if (kind === 'quotes_csv') return { filename: `myllo-preventivi-${day}.csv`, type: 'text/csv;charset=utf-8', text: quotesCsv(dump) };
  return { filename: `myllo-dati-${day}.json`, type: 'application/json', text: JSON.stringify(dump, null, 2) };
}

// ---- Actions of the screen ---------------------------------------------------

const api = createExportApi(dataApi as unknown as ExportClient);

const requireOnline = () => {
  if (globalThis.navigator?.onLine === false) throw new Error('Serve la connessione: riprova quando sei online.');
};

/** Read everything, record the export, then hand back the file. */
export async function exportData(userId: string, kind: ExportKind): Promise<{ filename: string; type: string; text: string }> {
  requireOnline();
  const scope = await rowScope(userId);
  const dump = await api.gather(scope, { trash: (await getServerFeatures(userId)).trash });
  await api.record(scope, kind);
  return exportFile(dump, kind);
}

/**
 * Delete the impresa on the server, then this device's copy. Refused while changes are waiting:
 * replayed afterwards they would recreate records.
 */
export async function closeAccount(userId: string): Promise<void> {
  requireOnline();
  const waiting = await pendingCount(userId);
  if (waiting) throw new Error(`Modifiche non ancora sincronizzate: ${waiting}. Aspetta la sincronizzazione, poi riprova.`);
  await api.deleteWorkspace(activeWorkspaceId(userId));
  // The server data is gone: a leftover local copy must not stop the sign-out.
  await deleteOwnDatabase(userId).catch(() => {});
}
