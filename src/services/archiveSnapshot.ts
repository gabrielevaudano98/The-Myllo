import { dataApi } from '../integrations/neon/client';
import { Client, ClientInfo, Quote, QuoteType, UnreadableQuote } from '../../types';
import { inspectQuoteRecord } from './db';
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
  const clients = await readCompleteList<ClientRow>((from, to) => dataApi
    .from('clients')
    .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language', { count: 'exact' })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<ClientRow>>, pageSize);
  const quotes = await readCompleteList<QuoteRow>((from, to) => dataApi
    .from('quotes')
    .select('id, client_id, quote_data, quote_number, created_at', { count: 'exact' })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<QuoteRow>>, pageSize);
  return mapArchiveRows(clients, quotes);
}
