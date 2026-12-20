import { neonAuth, dataApi } from '../integrations/neon/client';
import { Client, ClientInfo, Quote, QuoteType, UnreadableQuote } from '../../types';
import { classifyRemoteError } from '../domain/syncRetry';

// Neon/PostgREST returns status alongside error, not inside it. In particular,
// a 429/503 without a PostgreSQL error code must still be a transient failure.
// Transport failures use status 0; leave those as transport errors. The pinned
// SDK drops response headers, so no Retry-After value can be invented here.
function dataApiError(result: { error: unknown; status?: number }) {
  const { error, status } = result;
  if (typeof status !== 'number' || status < 100 || status > 599) return error;
  return { ...(error && typeof error === 'object' ? error : { message: String(error) }), status };
}

// A reconciliation read after duplicate-insert can itself fail transiently.
// Return that failure rather than parking an uncertain commit as a conflict.
function throwIfRemoteUncertain(result: { error: unknown; status?: number }) {
  if (!result.error) return;
  const failure = dataApiError(result);
  if (classifyRemoteError(failure).kind !== 'permanent') throw failure;
}

// A local/cached login is not proof of an authorized remote session after a
// suspended tab wakes. Both cache bypasses are needed: the Neon SDK's adapter
// cache (X-Force-Fetch) and the Better Auth server cookie cache.
export async function verifyReplaySession(userId: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const result = await neonAuth.getSession({
      query: { disableCookieCache: true },
      fetchOptions: {
        headers: { 'X-Force-Fetch': 'true' },
        cache: 'no-store',
        signal: controller.signal,
      },
    });
    if (result.error) {
      if (result.error.status === 401 || result.error.status === 403) return false;
      throw new Error('REPLAY_SESSION_UNCERTAIN');
    }
    const session = result.data?.session;
    return result.data?.user?.id === userId && session?.userId === userId &&
      new Date(session.expiresAt).getTime() > Date.now();
  } catch (error) {
    // The pinned Neon adapter can throw a wrapped HTTP error rather than
    // returning result.error. Read only the status; never log auth payloads.
    const status = (error as { error?: { status?: number }; status?: number } | null)?.error?.status ??
      (error as { status?: number } | null)?.status;
    if (status === 401 || status === 403) return false;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

const sanitizeQuoteForDb = (quote: Quote): Quote & { schemaVersion: number } => {
  const sanitizedRooms = (quote.rooms || []).map((room: any) => {
    const sanitizedPhotos = (room.referencePhotos || []).map((p: any) => ({
      id: p.id,
      name: p.name,
    }));
    return {
      ...room,
      referencePhotos: sanitizedPhotos.length > 0 ? sanitizedPhotos : undefined,
    };
  });

  return {
    ...quote,
    schemaVersion: SUPPORTED_QUOTE_SCHEMA_VERSION,
    rooms: sanitizedRooms,
  };
};

export const SUPPORTED_QUOTE_SCHEMA_VERSION = 1;

/** Per-record check: returns null when readable, otherwise why it must stay read-only. */
export const inspectQuoteRecord = (quoteData: unknown): Pick<UnreadableQuote, 'reason' | 'detail'> | null => {
  if (quoteData === null || typeof quoteData !== 'object' || Array.isArray(quoteData)) {
    return { reason: 'invalid-shape', detail: 'quote_data non è un oggetto' };
  }
  const d = quoteData as Record<string, unknown>;
  const v = d.schemaVersion;
  if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) {
    return { reason: 'invalid-shape', detail: 'versione documento non valida' };
  }
  if (typeof v === 'number' && v > SUPPORTED_QUOTE_SCHEMA_VERSION) {
    return { reason: 'future-version', detail: `versione documento ${v} non supportata (massimo ${SUPPORTED_QUOTE_SCHEMA_VERSION})` };
  }
  if (d.rooms !== undefined && !Array.isArray(d.rooms)) return { reason: 'invalid-shape', detail: 'rooms non è un elenco' };
  if (d.customModules !== undefined && !Array.isArray(d.customModules)) return { reason: 'invalid-shape', detail: 'customModules non è un elenco' };
  for (const k of ['discount', 'totalCost'] as const) {
    if (d[k] !== undefined && (typeof d[k] !== 'number' || !Number.isFinite(d[k] as number))) {
      return { reason: 'invalid-shape', detail: `${k} non è un numero` };
    }
  }
  return null;
};

export const getClientsWithQuotes = async (userId: string): Promise<Client[]> => {
  const clientsResult = await dataApi
    .from('clients')
    .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (clientsResult.error) throw dataApiError(clientsResult);
  const clientsData = clientsResult.data;

  const quotesResult = await dataApi
    .from('quotes')
    .select('id, client_id, quote_data, quote_number, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (quotesResult.error) throw dataApiError(quotesResult);
  const quotesData = quotesResult.data;

  const quotesByClient: Record<string, Quote[]> = {};
  const unreadableByClient: Record<string, UnreadableQuote[]> = {};
  (quotesData || []).forEach((q: any) => {
    const clientId = q.client_id;
    const quoteData = q.quote_data;
    const problem = inspectQuoteRecord(quoteData);
    if (problem) {
      // Never map to an editable draft: keep the stored payload as-is, read-only.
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
    const mapped: Quote = {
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
      pdfLanguage: quoteData?.pdfLanguage
    };
    if (!quotesByClient[clientId]) quotesByClient[clientId] = [];
    quotesByClient[clientId].push(mapped);
  });

  const clients: Client[] = (clientsData || []).map((c: any) => ({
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
      createdAt: c.created_at ? new Date(c.created_at).toISOString() : new Date().toISOString()
    } as ClientInfo,
    quotes: quotesByClient[c.id] || [],
    unreadableQuotes: unreadableByClient[c.id] || []
  }));

  return clients;
};

export const createClient = async (client: ClientInfo, userId: string) => {
  const payload = {
    id: client.id,
    user_id: userId,
    name: client.name,
    address: client.address,
    city: client.city,
    zip: client.zip,
    province: client.province,
    tax_id: client.taxId,
    email: client.email,
    phone: client.phone,
    pdf_language: client.pdfLanguage || 'it',
    created_at: client.createdAt
  };

  const result = await dataApi.from('clients').insert(payload).select().single();
  // A retry after a lost response must acknowledge an already-created record.
  // Never overwrite another request or another account on a uniqueness error.
  if (result.error?.code === '23505') {
    const existing = await dataApi.from('clients').select('id').match({ id: client.id, user_id: userId }).single();
    if (!existing.error && existing.data?.id === client.id) return existing.data;
    throwIfRemoteUncertain(existing);
  }
  if (result.error) throw dataApiError(result);
  return result.data;
};

export const updateClient = async (client: ClientInfo, userId: string) => {
  const payload = {
    name: client.name,
    address: client.address,
    city: client.city,
    zip: client.zip,
    province: client.province,
    tax_id: client.taxId,
    email: client.email,
    phone: client.phone,
    pdf_language: client.pdfLanguage || 'it',
  };

  const result = await dataApi
    .from('clients')
    .update(payload)
    .match({ id: client.id, user_id: userId })
    .select()
    .single();

  if (result.error) throw dataApiError(result);
  return result.data;
};

export const deleteClient = async (clientId: string, userId: string) => {
  // Related-quote deletion remains best effort for a definite rejection (the
  // database may cascade). But an uncertain/auth/throttled request must not be
  // followed by another write before its retry; the operation remains queued.
  const related = await dataApi.from('quotes').delete().match({ client_id: clientId, user_id: userId });
  throwIfRemoteUncertain(related);

  const result = await dataApi.from('clients').delete().match({ id: clientId, user_id: userId }).select();
  if (result.error) throw dataApiError(result);
  return result.data && result.data.length > 0 ? result.data[0] : null;
};

export const createQuote = async (clientId: string, quote: Quote, userId: string) => {
  const clientResult = await dataApi
    .from('clients')
    .select('id')
    .eq('id', clientId)
    .eq('user_id', userId)
    .single();

  if (clientResult.error) throw dataApiError(clientResult);
  if (!clientResult.data) throw { status: 404, message: 'Client not found or not owned by the current user.' };

  const sanitizedQuote = sanitizeQuoteForDb(quote);

  const payload = {
    id: sanitizedQuote.id,
    client_id: clientId,
    user_id: userId,
    quote_data: sanitizedQuote
    // quote_number gestito dal trigger DB
  };
  
  const result = await dataApi.from('quotes').insert(payload).select('id, quote_number').single();
  if (result.error?.code === '23505') {
    const existing = await dataApi.from('quotes').select('id, quote_number')
      .match({ id: quote.id, user_id: userId, client_id: clientId }).single();
    if (!existing.error && existing.data?.id === quote.id) return existing.data;
    throwIfRemoteUncertain(existing);
  }
  if (result.error) throw dataApiError(result);
  return result.data;
};

export const updateQuote = async (quote: Quote, userId: string) => {
  const sanitizedQuote = sanitizeQuoteForDb(quote);

  const payload = {
    quote_data: sanitizedQuote
  };
  const result = await dataApi.from('quotes').update(payload).match({ id: quote.id, user_id: userId }).select().single();
  if (result.error) throw dataApiError(result);
  return result.data;
};

/**
 * Current server copy of one quote, read just before replaying an edit (#30),
 * mapped with the same fallbacks as the archive so its revision can be compared
 * with the one this device last synchronised. null: the quote no longer exists.
 */
export const getQuoteForRevisionCheck = async (quoteId: string, userId: string): Promise<Record<string, unknown> | null> => {
  const result = await dataApi.from('quotes').select('id, quote_data, created_at')
    .match({ id: quoteId, user_id: userId }).maybeSingle();
  if (result.error) throw dataApiError(result);
  const row = result.data as { id: string; quote_data: unknown; created_at?: string | null } | null;
  if (!row) return null;
  const data = (row.quote_data && typeof row.quote_data === 'object' ? row.quote_data : {}) as { id?: string; createdAt?: string; date?: string };
  return {
    ...data,
    id: data.id || row.id,
    createdAt: data.createdAt || row.created_at || undefined,
    date: data.date || (row.created_at ? new Date(row.created_at).toLocaleDateString('it-IT') : ''),
  };
};

export const deleteQuote = async (quoteId: string, userId: string) => {
  const result = await dataApi.from('quotes').delete().match({ id: quoteId, user_id: userId }).select();
  if (result.error) throw dataApiError(result);
  return result.data && result.data.length > 0 ? result.data[0] : null;
};

export const getCompanySettings = async (userId: string) => {
  const result = await dataApi
    .from('company_settings')
    .select('settings')
    .eq('user_id', userId)
    .single();

  if (result.error && result.error.code !== 'PGRST116') throw dataApiError(result);
  return result.data?.settings || null;
};

export const upsertCompanySettings = async (userId: string, settings: any) => {
  const payload = {
    user_id: userId,
    settings: settings
  };

  const result = await dataApi
    .from('company_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select()
    .single();

  if (result.error) throw dataApiError(result);
  return result.data;
};