import type { jsPDF } from 'jspdf';
import type { CompanySettings, PdfStyle, Quote } from '../../types';
import { QuoteType } from '../../types';
import { loadPdfService } from './pdfLoader';

/**
 * Live preview of the first page (settings «Aspetto del PDF»). It runs the real generator and records what
 * is drawn on the page, in millimetres, so the preview cannot drift from the PDF. No PDF viewer needed:
 * phones do not show a PDF inside a page.
 */
export type PreviewShape =
  | { kind: 'text'; text: string; x: number; y: number; size: number; anchor: 'start' | 'middle' | 'end'; color: string; serif: boolean; bold: boolean; italic: boolean; width: number }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; fill?: string; stroke?: string; line: number }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; line: number }
  | { kind: 'image'; href: string; x: number; y: number; width: number; height: number };

const PT = 25.4 / 72;

/** Records the drawing calls on page 1; every call still reaches the document. */
export function recordFirstPage(doc: jsPDF): PreviewShape[] {
  const shapes: PreviewShape[] = [];
  const target = doc as unknown as Record<string, (...args: any[]) => any>;
  const wrap = (name: string, record: (...args: any[]) => void) => {
    const original = target[name];
    target[name] = function (this: unknown, ...args: any[]) {
      if (doc.getCurrentPageInfo().pageNumber === 1) record(...args);
      return original.apply(doc, args);
    };
  };
  wrap('text', (value: string | string[], x: number, y: number, options?: { align?: string }) => {
    const font = doc.getFont();
    const size = doc.getFontSize() * PT;
    (Array.isArray(value) ? value : String(value).split('\n')).forEach((text, index) => {
      if (!text.trim()) return;
      shapes.push({
        kind: 'text', text, x, y: y + index * size * doc.getLineHeightFactor(), size,
        anchor: options?.align === 'right' ? 'end' : options?.align === 'center' ? 'middle' : 'start',
        color: doc.getTextColor(), serif: /times/i.test(font.fontName), bold: /bold/i.test(font.fontStyle), italic: /italic/i.test(font.fontStyle),
        width: doc.getTextWidth(text),
      });
    });
  });
  wrap('rect', (x: number, y: number, width: number, height: number, style?: string | null) => shapes.push({
    kind: 'rect', x, y, width, height, line: doc.getLineWidth(),
    ...(style && /F|B/i.test(style) ? { fill: doc.getFillColor() } : {}),
    ...(!style || /S|D|B/i.test(style) ? { stroke: doc.getDrawColor() } : {}),
  }));
  wrap('line', (x1: number, y1: number, x2: number, y2: number) =>
    shapes.push({ kind: 'line', x1, y1, x2, y2, stroke: doc.getDrawColor(), line: doc.getLineWidth() }));
  wrap('addImage', (href: unknown, _format: string, x: number, y: number, width: number, height: number) => {
    if (typeof href === 'string') shapes.push({ kind: 'image', href, x, y, width, height });
  });
  return shapes;
}

/** Invented quote shown in the preview and in the sample PDF. */
export function sampleQuote(): Quote {
  const room = (id: string, name: string, walls: number, ceiling: number, extras: [string, number][]) => ({
    id, name, surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Idropittura lavabile bianca', paintCostPerSqm: 9,
    dimensions: { length: 0, width: 0, height: 0 }, areaWalls: walls, areaCeiling: ceiling, totalArea: walls + ceiling, roomTotalCost: 0,
    extras: [
      { id: `${id}-p`, name: 'Tinteggiatura', kind: 'painting', price: 9, type: 'per_sqm', appliedSurface: 'all' },
      ...extras.map(([label, price], index) => ({ id: `${id}-${index}`, name: label, kind: 'custom', price, type: 'fixed', quantity: 1 })),
    ],
  });
  const today = new Date();
  return {
    id: 'sample', quoteNumber: '12', type: QuoteType.INTERNI, date: today.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    subject: 'Tinteggiatura soggiorno e camera', pdfLanguage: 'it', discount: 0, totalCost: 0,
    rooms: [
      room('soggiorno', 'Soggiorno', 48, 24, [['Protezione di pavimenti e mobili', 80], ['Stuccatura dei fori', 60]]),
      room('camera', 'Camera', 36, 14, [['Rimozione della vecchia carta da parati', 150]]),
    ],
    pricing: { vat: { mode: 'rate', ratePct: 10 }, validityDays: 30 },
  } as unknown as Quote;
}

export async function buildPreview(settings: CompanySettings, style: PdfStyle, signal?: AbortSignal): Promise<{ doc: jsPDF; shapes: PreviewShape[] }> {
  let shapes: PreviewShape[] = [];
  const { generatePDF } = await loadPdfService();
  const doc = await generatePDF(sampleQuote(), { name: 'Maria Rossi', address: 'Via Garibaldi 10', zip: '10122', city: 'Torino', province: 'TO' } as never,
    { ...settings, name: settings.name?.trim() || 'La tua impresa', pdfStyle: style }, { signal, translate: false, onDocument: created => { shapes = recordFirstPage(created); } });
  return { doc, shapes };
}
