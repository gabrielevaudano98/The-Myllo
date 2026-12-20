type PdfService = typeof import('./pdfService');
let service: Promise<PdfService> | undefined;
let prepared = false;

/** Only load the heavy PDF and QR dependencies when the quote editor needs them. */
export function loadPdfService(importer: () => Promise<PdfService> = () => import('./pdfService')): Promise<PdfService> {
  if (!service) {
    service = importer().catch(error => {
      service = undefined;
      prepared = false;
      throw error;
    });
  }
  return service;
}

export async function preparePdfExport(): Promise<void> {
  if (prepared) return;
  const module = await loadPdfService();
  await module.preparePdfFonts();
  prepared = true;
}

export function canPrewarmPdf(navigatorState: Pick<Navigator, 'onLine'> & {
  connection?: { saveData?: boolean; effectiveType?: string };
}): boolean {
  const connection = navigatorState.connection;
  return navigatorState.onLine && !connection?.saveData &&
    connection?.effectiveType !== 'slow-2g' && connection?.effectiveType !== '2g';
}

export function pdfPrepared(): boolean {
  return prepared;
}
