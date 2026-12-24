// «Scarica PDF» on the customer page (#57): the same generator the professional uses, fed only with what
// GET /api/public-quote already returns. So the customer's address, tax code, work site and photos are not
// in this copy, and the professional's texts are printed as written (no translation service here).
// Loaded on demand: nothing of this module or of jsPDF is in the page's initial JavaScript.
import type { ClientInfo, CompanyLogo, CompanySettings, Quote } from '../../types.ts';
import { loadPdfService } from '../services/pdfLoader.ts';
import { normalizePdfStyle } from '../domain/pdfStyle.ts';
import { buildQuoteView, type PublicQuotePayload } from './document.ts';

export function pdfInput(payload: PublicQuotePayload, logo: CompanyLogo | null = null) {
  const view = buildQuoteView(payload);
  const { logo: _dataUrl, ...company } = payload.company;
  const quote = {
    rooms: [], workItems: [], discount: 0, ...payload.quote,
    id: '', quoteNumber: view.ref, pdfLanguage: view.lang,
  } as Quote;
  const client = { id: '', name: view.clientName } as ClientInfo;
  const settings = {
    name: '', address: '', city: '', vat: '', cf: '', email: '', phone: '', website: '', disclaimer: '',
    ...company, logo, pdfStyle: normalizePdfStyle(company.pdfStyle),
  } as CompanySettings;
  const prefix = view.lang === 'it' ? 'Preventivo' : 'Quote';
  const ref = view.ref.replace(/[^\w.-]+/g, '-');
  return { quote, client, settings, fileName: `${ref ? `${prefix}_${ref}` : prefix}.pdf` };
}

/** The endpoint returns the logo as a data URL; the PDF header also needs its pixel size. */
function measureLogo(dataUrl: string | undefined): Promise<CompanyLogo | null> {
  if (!dataUrl) return Promise.resolve(null);
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve({
      dataUrl, width: image.naturalWidth, height: image.naturalHeight,
      mime: dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
    });
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

export async function downloadQuotePdf(payload: PublicQuotePayload): Promise<void> {
  const { quote, client, settings, fileName } = pdfInput(payload, await measureLogo(payload.company.logo));
  const { generatePDF } = await loadPdfService();
  const doc = await generatePDF(quote, client, settings, { translate: false });
  doc.save(fileName);
}
