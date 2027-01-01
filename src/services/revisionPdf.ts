// The PDF actually sent with a revision (#56). When a revision is finalized (email, WhatsApp,
// download or «segna come inviato») the exact bytes are queued in the attachments upload queue
// (kind `revision_pdf`, attachment id = revision id): they survive offline and a closed tab. Once
// the server confirmed the file, `linkRevisionPdf` writes its key on the revision (RPC of 0015).
// `openRevisionPdf` gives back that file; only when there is none it rebuilds the document from the
// revision snapshot and says it is a reconstruction.
import type { ClientInfo, CompanySettings, Quote } from '../../types';
import { enqueueAttachment, listAttachmentUploads, readUploadData, type AttachmentUpload } from './attachments/queue';
import { getAttachmentUrl } from './attachments/urls';
import { AttachmentError, dataUrlBytes } from './attachments/upload';
import type { RevisionDetail } from './remote/revisions';
import { loadPdfService, preparePdfExport } from './pdfLoader';
import { fileSafeCode } from '../domain/quoteNumbering';
import { logger } from './logger';

export const RECONSTRUCTION_NOTICE = 'PDF ricostruito dai dati inviati: la grafica può essere diversa e mancano le foto. Il file originale non è stato salvato.';
export const OFFLINE_NOTICE = 'Il PDF di questa revisione si apre quando torni online.';

/** Queue record of a sent PDF. */
export type RevisionPdfUpload = AttachmentUpload & { revisionPdf?: { revisionId: string } };
export const isRevisionPdfUpload = (record: AttachmentUpload): record is RevisionPdfUpload => record.kind === 'revision_pdf';

export interface KeepRevisionPdfInput { revisionId: string; quoteId: string; pdf: Blob; userId: string }

/**
 * Keep the exact PDF that left the device. Works offline: the file waits in the upload queue and the
 * photo sync uploads it. Never throws (the send already happened): false = not kept (e.g. over 10 MB).
 */
export async function keepRevisionPdf({ revisionId, quoteId, pdf, userId }: KeepRevisionPdfInput,
  enqueue: typeof enqueueAttachment = enqueueAttachment): Promise<boolean> {
  try {
    const file = pdf.type === 'application/pdf' ? pdf : new Blob([pdf], { type: 'application/pdf' });
    const request = { id: revisionId, kind: 'revision_pdf' as const, quoteId, visibility: 'internal' as const, revisionPdf: { revisionId } };
    await enqueue(request, file, userId);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('myllo:queue'));
    return true;
  } catch (error) {
    logger.warn('revision_pdf.keep_failed', { error: error instanceof AttachmentError ? error.code : (error as Error)?.name });
    return false;
  }
}

/**
 * After the server confirmed the file: write its key on the revision. A server without 0015 is fine
 * (the file is found by the revision id). Any other failure throws: the queue keeps the record and
 * tries again later (e.g. the revision is still in the outbox).
 */
// Loaded on demand: the photo sync must not pull the Data API client in with it.
const revisionsApi = () => import('./remote/revisions');

export async function linkRevisionPdf(record: RevisionPdfUpload,
  attach: (revisionId: string) => Promise<unknown> = async id => (await revisionsApi()).attachRevisionPdf(id)): Promise<void> {
  try {
    await attach(record.revisionPdf?.revisionId ?? record.id);
  } catch (error) {
    if ((await revisionsApi()).isRevisionsUnavailable(error)) return;
    throw error;
  }
}

/** jsPDF-like wrapper of stored bytes, so PdfViewerModal shows, downloads and shares them unchanged. */
export interface PdfDocLike {
  output(type: 'blob'): Blob;
  output(type: 'bloburl'): string;
  output(type: string): unknown;
  save(fileName: string): void;
}
export function storedPdfDoc(blob: Blob): PdfDocLike {
  return {
    output(type: string): never {
      if (type === 'blob') return blob as never;
      if (type === 'bloburl') return URL.createObjectURL(blob) as never;
      throw new Error(`Formato non disponibile: ${type}`);
    },
    save(fileName: string) {
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    },
  } as PdfDocLike;
}

export type RevisionPdfSource = 'stored' | 'device' | 'reconstruction';
export interface OpenedRevisionPdf {
  /** For PdfViewerModal (`pdfDoc`). */
  doc: PdfDocLike | unknown;
  name: string;
  source: RevisionPdfSource;
  /** Shown next to the PDF when it is not the original file. */
  notice?: string;
}

export interface OpenRevisionPdfDeps {
  fetch: typeof fetch;
  getUrl: (id: string, userId: string) => Promise<string>;
  listUploads: (userId: string) => Promise<AttachmentUpload[]>;
  readUpload: (record: Pick<AttachmentUpload, 'blobRef'>, userId: string) => Promise<string | null>;
  getRevision: (id: string) => Promise<RevisionDetail | null>;
  rebuild: (quote: Quote, client: ClientInfo, company: CompanySettings) => Promise<unknown>;
  online: () => boolean;
}
const defaultOpenDeps: OpenRevisionPdfDeps = {
  fetch: (...args) => fetch(...args),
  getUrl: (id, userId) => getAttachmentUrl(id, userId),
  listUploads: listAttachmentUploads,
  readUpload: readUploadData,
  getRevision: async id => (await revisionsApi()).getRevision(id),
  rebuild: async (quote, client, company) => {
    await preparePdfExport();
    const { generatePDF } = await loadPdfService();
    return generatePDF(quote, client, company, { hideFooter: false, showDetails: true, showImages: false, excludeQr: false });
  },
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
};

export class RevisionPdfError extends Error {
  readonly code: 'OFFLINE' | 'NOT_FOUND';
  constructor(code: 'OFFLINE' | 'NOT_FOUND', message: string) { super(message); this.name = 'RevisionPdfError'; this.code = code; }
}

/** Refusals after which the stored file is simply not there (old revision, storage off): rebuild. */
const NO_STORED_FILE = new Set(['NOT_FOUND', 'NOT_READY', 'NOT_CONFIGURED']);

/**
 * Open the PDF of a sent revision: the stored file, else the copy still waiting on this device,
 * else a reconstruction from the snapshot (labelled). Throws RevisionPdfError with an Italian message.
 */
export async function openRevisionPdf(revisionId: string, options: { userId: string; printedRef?: string; revisionNo?: number },
  deps: OpenRevisionPdfDeps = defaultOpenDeps): Promise<OpenedRevisionPdf> {
  const { userId } = options;
  const baseName = (ref?: string, no?: number) => `Preventivo_${fileSafeCode(ref || revisionId.slice(0, 6))}${no ? `_rev${no}` : ''}`;
  const name = baseName(options.printedRef, options.revisionNo);

  if (deps.online()) {
    try {
      const url = await deps.getUrl(revisionId, userId);
      const response = await deps.fetch(url);
      if (response.ok) return { doc: storedPdfDoc(new Blob([await response.blob()], { type: 'application/pdf' })), name: `${name}.pdf`, source: 'stored' };
      logger.warn('revision_pdf.download_failed', { status: response.status });
    } catch (error) {
      const code = error instanceof AttachmentError ? error.code : '';
      if (!NO_STORED_FILE.has(code)) logger.warn('revision_pdf.download_failed', { code: code || (error as Error)?.name });
    }
  }

  const queued = (await deps.listUploads(userId).catch(() => [])).find(record => record.id === revisionId && record.kind === 'revision_pdf');
  const dataUrl = queued ? await deps.readUpload(queued, userId).catch(() => null) : null;
  if (dataUrl) return { doc: storedPdfDoc(new Blob([dataUrlBytes(dataUrl)], { type: 'application/pdf' })), name: `${name}.pdf`, source: 'device' };

  if (!deps.online()) throw new RevisionPdfError('OFFLINE', OFFLINE_NOTICE);
  const detail = await deps.getRevision(revisionId);
  if (!detail) throw new RevisionPdfError('NOT_FOUND', 'Revisione non trovata.');
  const doc = await deps.rebuild(detail.quoteSnapshot as unknown as Quote, detail.clientSnapshot as unknown as ClientInfo, detail.companySnapshot as unknown as CompanySettings);
  return { doc, name: `${baseName(detail.printedRef, detail.revisionNo)}_ricostruito.pdf`, source: 'reconstruction', notice: RECONSTRUCTION_NOTICE };
}
