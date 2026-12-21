import { dataApi } from '../integrations/neon/client';
import { Client, ClientInfo, Quote, QuoteType, UnreadableQuote } from '../../types';
import { getServerFeatures, inspectQuoteRecord, isSchemaMissing, purgeExpiredTrash, rowScope } from './db';
import { storedSchemaVersion } from './contracts/records';
import { insertWorkspace, refreshWorkspaces } from './workspace';
import { ARCHIVE_PAGE_SIZE, readCompleteList, type ArchivePage, type CompleteArchive } from './archiveContract';

export * from './archiveContract';

type ClientRow = { id: string; [key: string]: any };
type QuoteRow = { id: string; client_id: string; quote_data: any; quote_number?: string | number | null; created_at?: string | null };

// Mirrors the mapping of db.getClientsWithQuotes, applied to paged rows.
export function mapArchiveRows(clientsData: ClientRow[], quotesData: QuoteRow[]): CompleteArchive {
  const quotesByClient: Record<string, Quote[]> = {};
  const unreadableByClient: Record<string, UnreadableQuote[]> = {};
  quotesData.forEach(q => {
    const clientId = q.client_id;
    const quoteData = q.quote_data;
    const problem = inspectQuoteRecord(quoteData);
    if (problem) {
      (unreadableByClient[clientId] ||= []).push({
        id: (quoteData && typeof quoteData === 'object' && typeof quoteData.id === 'string' && quoteData.id) || q.id,
        clientId,
        quoteNumber: q.quote_number == null ? undefined : String(q.quote_number),
        createdAt: q.created_at ?? undefined,
        ...problem,
        raw: quoteData,
      });
      return;
    }
    // Unknown fields (newer build) are kept so a later save writes them back (#27).
    const { schemaVersion: _version, ...unknownFields } = quoteData ?? {};
    const mapped: Quote = {
      ...unknownFields,
      ...storedSchemaVersion(quoteData),
      id: quoteData?.id || q.id,
      quoteNumber: q.quote_number == null ? undefined : String(q.quote_number),
      createdAt: quoteData?.createdAt || q.created_at || undefined,
      date: quoteData?.date || (q.created_at ? new Date(q.created_at).toLocaleDateString('it-IT') : ''),
      type: quoteData?.type || QuoteType.INTERNI,
      rooms: quoteData?.rooms || [],
      discount: quoteData?.discount || 0,
      totalCost: quoteData?.totalCost || 0,
      subject: quoteData?.subject,
      customModules: quoteData?.customModules || [],
      externalArea: quoteData?.externalArea,
      workItems: quoteData?.workItems,
      notes: quoteData?.notes,
      renderingPhotos: quoteData?.renderingPhotos,
      showImages: quoteData?.showImages,
      pdfLanguage: quoteData?.pdfLanguage,
    };
    (quotesByClient[clientId] ||= []).push(mapped);
  });
  const clients: Client[] = clientsData.map(c => ({
    info: {
      id: c.id,
      name: c.name || '',
      address: c.address || '',
      city: c.city || '',
      zip: c.zip || '',
      province: c.province || '',
      taxId: c.tax_id || '',
      email: c.email || '',
      phone: c.phone || '',
      pdfLanguage: c.pdf_language || 'it',
      createdAt: c.created_at ? new Date(c.created_at).toISOString() : new Date().toISOString(),
    } as ClientInfo,
    quotes: quotesByClient[c.id] || [],
    unreadableQuotes: unreadableByClient[c.id] || [],
  }));
  return { complete: true, clients, counts: { clients: clientsData.length, quotes: quotesData.length } };
}

/** Read every page of the account's archive or throw; never returns a partial list. */
export async function fetchCompleteArchive(userId: string, pageSize = ARCHIVE_PAGE_SIZE): Promise<CompleteArchive> {
  const scope = await rowScope(userId);
  // Migrated schema (#50): rows in the trash are not part of the archive.
  const trash = (await getServerFeatures(userId)).trash;
  const live = <Q extends { is: (column: string, value: null) => Q }>(query: Q) => trash ? query.is('deleted_at', null) : query;
  const clients = await readCompleteList<ClientRow>((from, to) => live(dataApi
    .from('clients')
    .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language', { count: 'exact' })
    .eq(...scope))
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<ClientRow>>, pageSize);
  const quotes = await readCompleteList<QuoteRow>((from, to) => live(dataApi
    .from('quotes')
    .select('id, client_id, quote_data, quote_number, created_at', { count: 'exact' })
    .eq(...scope))
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<QuoteRow>>, pageSize);
  // Another account's workspace: after the access is withdrawn the server
  // answers with empty lists, which must not replace the local copy (and its
  // unsent work) before the user has been warned.
  if (insertWorkspace(userId, scope).workspace_id) {
    const { memberships } = await refreshWorkspaces(userId);
    if (!memberships.some(m => m.workspaceId === scope[1])) throw new Error('WORKSPACE_ACCESS_LOST');
  }
  return mapArchiveRows(clients, quotes);
}

/** A customer in the server trash, with the quotes that went with it. */
export interface TrashedClient { info: ClientInfo; quotes: Quote[]; deletedAt: string }
/** A quote deleted on its own (its customer may be live or in the trash). */
export interface TrashedQuote { clientId: string; quote: Quote; deletedAt: string }
export interface ServerTrash { clients: TrashedClient[]; quotes: TrashedQuote[] }

/**
 * The account's trash on the server (#50), after deleting the items past the
 * retention. null when the schema has no trash (migration 0003 not applied).
 */
export async function fetchServerTrash(userId: string, pageSize = ARCHIVE_PAGE_SIZE): Promise<ServerTrash | null> {
  const scope = await rowScope(userId);
  if (!(await getServerFeatures(userId)).trash) return null;
  try {
    await purgeExpiredTrash(userId);
    const clientRows = await readCompleteList<ClientRow>((from, to) => dataApi
      .from('clients')
      .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language, deleted_at', { count: 'exact' })
      .eq(...scope).not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to) as PromiseLike<ArchivePage<ClientRow>>, pageSize);
    const quoteRows = await readCompleteList<QuoteRow & { deleted_at: string; deleted_with_client?: boolean }>((from, to) => dataApi
      .from('quotes')
      .select('id, client_id, quote_data, quote_number, created_at, deleted_at, deleted_with_client', { count: 'exact' })
      .eq(...scope).not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to) as PromiseLike<ArchivePage<QuoteRow & { deleted_at: string; deleted_with_client?: boolean }>>, pageSize);
    const withClient = quoteRows.filter(q => q.deleted_with_client && clientRows.some(c => c.id === q.client_id));
    const mapped = mapArchiveRows(clientRows, withClient);
    const deletedAt = new Map(clientRows.map(c => [c.id, String(c.deleted_at)]));
    const single = quoteRows.filter(q => !withClient.includes(q));
    const singleMapped = mapArchiveRows([...new Set(single.map(q => q.client_id))].map(id => ({ id })), single).clients.flatMap(c => c.quotes.map(quote => ({ clientId: c.info.id, quote })));
    const quoteDeletedAt = new Map(single.map(q => [q.id, String(q.deleted_at)]));
    return {
      clients: mapped.clients.map(c => ({ info: c.info, quotes: c.quotes, deletedAt: deletedAt.get(c.info.id)! })),
      quotes: singleMapped.map(({ clientId, quote }) => ({ clientId, quote, deletedAt: quoteDeletedAt.get(quote.id)! })),
    };
  } catch (error) {
    if (isSchemaMissing(error)) return null;
    throw error;
  }
}
