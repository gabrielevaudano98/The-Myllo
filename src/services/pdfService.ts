/// <reference types="vite/client" />
import { discountError, totals, workLine } from '../domain/quote';
import { quotePricingIssue, roomRows } from '../domain/roomLines';
import { formatMoney, formatNumber, resolveLocale, unitSymbol } from '../domain/format';
import { companyFooterLines, companyHeaderLines } from "../domain/companyContact";
import { Quote, ClientInfo, CompanySettings, QuoteType } from "../types";
import { loadImage, addFontFromUrl, fetchPdfFont, renderHtmlBlock } from './helpers';
import { translateLabel, translateHtml } from '../i18n/pdf';
import { publicRoomNote } from '../domain/roomNotes';
import { translateHtmlRemote, isAbortError, TranslationAbortError } from './translation';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable/es';
import QRCode from 'qrcode';
import { resolveQrTarget } from "../domain/qrTarget";
import { scaledSize } from '../domain/emailAttachment';
import { buildPdfImageItems, type PdfImageSelection } from '../domain/pdfImages';
import { planPdfImage, type SkippedPdfImage } from '../utils/pdfImageFormat';

const FONT_FILES = [
  ['WorkSans-Regular.ttf', 'normal'],
  ['WorkSans-SemiBold.ttf', 'bold'],
] as const;
const fontUrl = (file: string) => `${import.meta.env?.BASE_URL ?? '/'}assets/fonts/${file}`;

export async function preparePdfFonts() {
  try { await Promise.all(FONT_FILES.map(([file]) => fetchPdfFont(fontUrl(file)))); }
  catch (error) { throw new PdfFontError(error); }
}

export class PdfFontError extends Error {
  readonly cause: unknown;

  constructor(cause: unknown) {
    super('Font del PDF non disponibile. Riconnettiti a Internet e riprova.');
    this.cause = cause;
    this.name = 'PdfFontError';
  }
}

export interface UntranslatedBlock { text: string; lang: string; reason: string }
export interface PdfProgress { completed: number; total: number }
export interface PdfGenerationOptions {
  /** Cancels generation; pending translation requests are aborted and late responses discarded. */
  signal?: AbortSignal;
  /** Per translation request timeout (ms). */
  translationTimeoutMs?: number;
  /** Called whenever a distinct text/language translation request starts or completes. */
  onProgress?: (progress: PdfProgress) => void;
  /** Successful translations by text, reused on a selective retry so only failed blocks are requested again. */
  translationCache?: Map<string, string>;
}

export const generatePDF = async (quote: Quote, client: ClientInfo, settings: CompanySettings, options?: { hideFooter?: boolean, showDetails?: boolean, showImages?: boolean, excludeQr?: boolean, imageSelection?: PdfImageSelection, imageOptimization?: { maxDimension: number; quality: number } } & PdfGenerationOptions): Promise<jsPDF> => {
  const signal = options?.signal;
  const throwIfAborted = () => { if (signal?.aborted) throw new TranslationAbortError(); };
  throwIfAborted();
  const invalidDiscount = discountError(quote);
  if (invalidDiscount) throw new Error(invalidDiscount);
  const pricingIssue = quotePricingIssue(quote);
  if (pricingIssue) throw new Error(pricingIssue);
  const language = (quote.pdfLanguage || client.pdfLanguage || settings.pdfLanguage || 'it').toLowerCase();
  const lang = language === 'italiano' ? 'it' : language.split(/[-_]/)[0];
  const hideFooterBanner = options?.hideFooter || false;
  const showDetailsColumn = options?.showDetails !== false;
  const includeImages = options?.showImages !== false;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  const FONT = 'WorkSans';
  try {
    await Promise.all(FONT_FILES.map(([file, style]) => addFontFromUrl(doc, fontUrl(file), file, FONT, style)));
  } catch (error) {
    throw new PdfFontError(error);
  }

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  const bottomMargin = hideFooterBanner ? 15 : 34;
  const pageBottom = pageHeight - bottomMargin;
  const sizes = { title: 22, h1: 14, h2: 12, body: 9.5, small: 8, footer: 7 };

  const COLORS: Record<"primary" | "accent" | "accentLight" | "textMed" | "divider", [number, number, number]> = {
    primary: [23, 47, 44],
    accent: [16, 63, 57], 
    accentLight: [248, 247, 239],
    textMed: [72, 92, 85],
    divider: [213, 222, 214]
  };

  let qrDataUrl: string | null = null;
  if (!hideFooterBanner && !options?.excludeQr) {
    try {
      const target = resolveQrTarget(settings.website);
      if (target.ok) qrDataUrl = await QRCode.toDataURL(target.url, { width: 150, margin: 1 });
    } catch { qrDataUrl = null; }
  }

  const isItalian = (l?: string) => {
    if (!l) return true;
    const v = l.toLowerCase();
    return v === 'it' || v === 'italiano' || v.startsWith('it');
  };

  const untranslated = new Map<string, UntranslatedBlock>();
  const cache = options?.translationCache;
  let requested = 0;
  let completed = 0;
  const report = () => options?.onProgress?.({ completed, total: requested });

  const translate = async (text: string | undefined): Promise<string> => {
    if (!text) return '';
    if (isItalian(lang)) return text;
    const looksLikeHtml = /<[^>]+>/g.test(text);
    const cached = cache?.get(`${lang}\u0000${text}`);
    if (cached !== undefined) return cached;
    requested++; report();
    const finish = () => { completed++; report(); };
    const plain = (html: string) => {
      try {
        if (typeof DOMParser !== 'undefined') return (new DOMParser().parseFromString(html, 'text/html').body.textContent || '').trim();
      } catch { /* fall through */ }
      return html.replace(/<\/?[^>]+(>|$)/g, "").trim();
    };
    try {
      const translated = await translateHtmlRemote(looksLikeHtml ? text : `<p>${text}</p>`, lang, { signal, timeoutMs: options?.translationTimeoutMs });
      throwIfAborted();
      const result = looksLikeHtml ? translated : plain(translated);
      cache?.set(`${lang}\u0000${text}`, result);
      finish();
      return result;
    } catch (e) {
      if (isAbortError(e) || signal?.aborted) throw new TranslationAbortError();
      untranslated.set(text, { text, lang, reason: e instanceof Error ? e.message : String(e) });
      finish();
      // Remote translation failed: keep the block usable with the local dictionary and flag it for review/retry.
      try { return translateHtml(text, lang); } catch { return text; }
    }
  };

  const translations = new Map<string, Promise<string>>();
  const safeTranslate = (text?: string) => {
    if (!text || lang === 'it') return Promise.resolve(text || '');
    let pending = translations.get(text);
    if (!pending) {
      pending = translate(text);
      translations.set(text, pending);
    }
    return pending;
  };

  const localizeUnit = (u: string | undefined) => {
    if (!u) return '';
    const code = u.toLowerCase();
    if (unitSymbol(u) !== u.trim() || code === 'h') return unitSymbol(u);
    if (code === 'un' || code === 'pcs' || code === 'unit') {
      switch (lang) {
        case 'it': return 'un';
        case 'en': return 'pcs';
        case 'fr': return 'u.';
        case 'es': return 'ud';
        case 'de': return 'Stk';
        case 'pl': return 'szt';
        default: return 'pcs';
      }
    }
    return u;
  };

  const label = (key: string) => translateLabel(lang, key);
  const numberLocale = resolveLocale(lang);
  // Keep (narrow) no-break spaces out of the PDF text so every embedded font renders them as a plain gap.
  const pdfText = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
  const amount = (value: number) => pdfText(formatMoney(value, numberLocale));
  const displayId = quote.quoteNumber || (quote.id || '').substring(0, 6).toUpperCase();
  let currentY = 35;
  const newPage = () => { doc.addPage(); currentY = 25; };
  const reserve = (height: number) => {
    if (currentY + height > pageBottom) newPage();
  };
  const type = (size: number, weight: 'normal' | 'bold', color = COLORS.primary) =>
    doc.setFont(FONT, weight).setFontSize(size).setTextColor(...color);
  const linesFor = (text: string, width: number, size: number, weight: 'normal' | 'bold') => {
    type(size, weight);
    return doc.splitTextToSize(text, width) as string[];
  };
  const flow = (text: string, size = sizes.body, weight: 'normal' | 'bold' = 'normal', color = COLORS.textMed) => {
    const lines = linesFor(text, contentWidth, size, weight);
    for (const line of lines) {
      reserve(size * .45);
      type(size, weight, color).text(line, margin, currentY);
      currentY += size * .45;
    }
  };
  const heading = (text: string, keepWith = 10) => {
    reserve(keepWith + 12);
    flow(text, sizes.h1, 'bold', COLORS.accent);
    doc.setDrawColor(...COLORS.divider).setLineWidth(.3).line(margin, currentY, pageWidth - margin, currentY);
    currentY += 6;
  };

  doc.setFillColor(...COLORS.accent).rect(0, 0, pageWidth, 44, 'F');
  type(26, 'bold', [255, 255, 255]).text(label('PREVENTIVO'), margin, 19, { maxWidth: contentWidth });
  // The colored masthead has space for document metadata. Long values flow into the body.
  const metadata = `${label('DOCUMENT_NUMBER')}: ${displayId}   ·   ${label('DATE_LABEL')}: ${quote.date || ''}`;
  if (linesFor(metadata, contentWidth, sizes.body, 'normal').length <= 2) {
    flow(metadata, sizes.body, 'normal', [255, 255, 255]);
    currentY = 56;
  } else {
    currentY = 56;
    flow(metadata);
    currentY += 6;
  }

  const gap = 10;
  const columnWidth = (contentWidth - gap) / 2;
  const cityLine = `${client.zip || ''} ${client.city || ''} ${client.province ? `(${client.province})` : ''}`.trim();
  const details = [
    [label('SUPPLIER'), (settings.name || '').trim(), ...companyHeaderLines(settings)],
    [label('CLIENT'), client.name, client.address, cityLine, client.taxId && `C.F./P.IVA: ${client.taxId}`],
  ].map(([title, name, ...values]) => [
    ...linesFor(title, columnWidth, sizes.small, 'bold').map(text => ({ text, title: true, name: false })),
    ...linesFor(name || '', columnWidth, sizes.body, 'bold').map(text => ({ text, title: false, name: true })),
    ...values.filter(Boolean).flatMap(value => linesFor(value!, columnWidth, sizes.body, 'normal').map(text => ({ text, title: false, name: false }))),
  ]);
  const detailRows = Math.max(...details.map(column => column.length));
  for (let index = 0; index < detailRows; index++) {
    reserve(5);
    details.forEach((column, columnIndex) => {
      const row = column[index];
      if (!row) return;
      const color = row.title ? COLORS.accent : row.name ? COLORS.primary : COLORS.textMed;
      type(row.title ? sizes.small : sizes.body, row.title || row.name ? 'bold' : 'normal', color)
        .text(row.text, margin + columnIndex * (columnWidth + gap), currentY);
    });
    currentY += 5;
  }
  currentY += 9;

  if (quote.subject) {
    reserve(14);
    type(sizes.small, 'bold', COLORS.accent).text(label('SUBJECT'), margin, currentY);
    currentY += 5.5;
    flow(await safeTranslate(quote.subject), sizes.h2, 'bold', COLORS.primary);
    currentY += 7;
  }

  if (quote.customModules?.length) {
    heading(label('DESCRIPTION_WORKS'));
    for (const mod of quote.customModules) {
      reserve(13);
      if (mod.title) flow(await safeTranslate(mod.title), sizes.body + .5, 'bold', COLORS.primary);
      const contentHtml = await safeTranslate(mod.content);
      currentY = renderHtmlBlock(doc, contentHtml, margin, currentY, contentWidth, FONT, sizes, COLORS.textMed, bottomMargin);
      currentY += 6;
    }
  }

  heading(label('ECONOMIC_DETAIL'), 24);
  const tableHead = [[
    translateLabel(lang, 'TABLE_DESCR'),
    ...(showDetailsColumn ? [translateLabel(lang, 'TABLE_DETAIL')] : []),
    translateLabel(lang, 'TABLE_UNIT_PRICE'),
    translateLabel(lang, 'TABLE_UOM'),
    translateLabel(lang, 'TABLE_QTY'),
    translateLabel(lang, 'TABLE_AMOUNT')
  ]];

  const tableBody: any[] = [];
  const colSpanCount = showDetailsColumn ? 6 : 5;
  const formatLine = (line: ReturnType<typeof workLine>) => {
    const { price, billing, qty, amountCents } = line;
    const unit = billing === 'per_sqm' ? 'mq' : billing === 'per_hour' ? 'h' : 'un';
    return [pdfText(formatMoney(price, numberLocale, 12)), localizeUnit(unit), pdfText(formatNumber(qty, numberLocale)), amount(amountCents / 100)];
  };


  if (quote.type === QuoteType.INTERNI) {
    for (const room of quote.rooms ?? []) {
      const translatedRoomName = await safeTranslate(room.name);
      const { rows, legacyCents } = roomRows(room);
      const styles = { fillColor: COLORS.accentLight, fontStyle: 'bold', textColor: COLORS.primary, cellPadding: 3 };
      const roomHeader = [{ content: translatedRoomName, colSpan: legacyCents ? colSpanCount - 1 : colSpanCount, styles }];
      if (legacyCents) roomHeader.push({ content: amount(legacyCents / 100), colSpan: 1, styles: { ...styles, halign: 'right' } as any });
      tableBody.push(roomHeader);

      // Rows, quantities and units come from the shared domain so the PDF matches the editor.
      for (const row of rows) {
        let rowLabel = await safeTranslate(row.name);
        let detail = '-';
        if (row.kind === 'paint') {
          const surfaceLabel = row.surface === 'walls' ? 'Pareti' : row.surface === 'ceiling' ? 'Soffitto' : '';
          if (surfaceLabel) rowLabel += ' ' + await safeTranslate(surfaceLabel);
          const paintType = row.surface === 'ceiling' ? room.ceilingPaintType || room.paintType : room.paintType;
          detail = await safeTranslate(paintType || '') || '-';
        }
        tableBody.push([rowLabel, ...(showDetailsColumn ? [detail] : []), ...formatLine(row)]);
      }
      // Only the reviewed client note is exported; internal notes never reach the PDF or the translator (#80).
      const clientNote = publicRoomNote(room);
      if (clientNote) {
        tableBody.push([{ content: await safeTranslate(clientNote), colSpan: colSpanCount, styles: { fontStyle: 'italic', textColor: COLORS.textMed } }]);
      }
    }
  } else {
    for (const item of (quote.workItems || [])) {
      const translatedWorkName = await safeTranslate(item.name);
      const translatedWorkTitle = await safeTranslate(item.title || '');
      tableBody.push([translatedWorkName || 'Lavorazione', ...(showDetailsColumn ? [translatedWorkTitle || '-'] : []), ...formatLine(workLine(item))]);
    }
  }

  const columnStyles: any = showDetailsColumn 
    ? { 0: { cellWidth: 55 }, 1: { cellWidth: 40 }, 2: { halign: 'right' }, 3: { halign: 'center' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' } }
    : { 0: { cellWidth: 95 }, 1: { halign: 'right' }, 2: { halign: 'center' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } };

  autoTable(doc, {
    startY: currentY,
    head: tableHead,
    body: tableBody,
    theme: 'striped',
    styles: { font: FONT, fontSize: 8.5, cellPadding: 2.5, textColor: COLORS.primary },
    headStyles: { fillColor: COLORS.primary, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    columnStyles: columnStyles,
    alternateRowStyles: { fillColor: COLORS.accentLight },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
    margin: { left: margin, right: margin, top: 25, bottom: bottomMargin }
  });

  currentY = (doc as any).lastAutoTable.finalY + 9;

  const { subtotal, discount, totalCost } = totals(quote);
  const rows = [
    [label('SUBTOTAL'), amount(subtotal)],
    ...(discount > 0 ? [[label('DISCOUNT'), `− ${amount(discount)}`]] : []),
  ];
  const boxHeight = rows.length * 7 + 24;
  reserve(boxHeight);
  const totalWidth = contentWidth * .42;
  doc.setFillColor(...COLORS.accentLight).rect(margin, currentY, contentWidth, boxHeight, 'F');
  doc.setFillColor(...COLORS.accent).rect(pageWidth - margin - totalWidth, currentY, totalWidth, boxHeight, 'F');
  rows.forEach(([text, value], index) => {
    const y = currentY + 11 + index * 7;
    type(sizes.small, 'normal', COLORS.textMed).text(text, margin + 6, y, { maxWidth: contentWidth * .32 });
    type(sizes.body, 'bold');
    const width = contentWidth * .22;
    if (doc.getTextWidth(value) > width) doc.setFontSize(sizes.body * width / doc.getTextWidth(value));
    doc.text(value, pageWidth - margin - totalWidth - 5, y, { align: 'right' });
  });
  const totalX = pageWidth - margin - totalWidth + 6;
  type(sizes.small, 'bold', [255, 255, 255]).text(label('NET_TOTAL'), totalX, currentY + 10, { maxWidth: totalWidth - 12 });
  const value = amount(totalCost);
  type(21, 'bold', [255, 255, 255]);
  if (doc.getTextWidth(value) > totalWidth - 12) doc.setFontSize(21 * (totalWidth - 12) / doc.getTextWidth(value));
  doc.text(value, totalX, currentY + boxHeight - 8);
  currentY += boxHeight + 10;

  if (quote.notes) {
    heading(await safeTranslate('NOTE'));
    const translatedNotes = await safeTranslate(quote.notes);
    currentY = renderHtmlBlock(doc, translatedNotes.replace(/\n/g, '<br/>'), margin, currentY, contentWidth, FONT, sizes, COLORS.primary, bottomMargin);
    currentY += 7;
  }

  if (settings.disclaimer || settings.footnote) {
    heading(label('TERMS'));
    const disclaimer = await safeTranslate(settings.disclaimer);
    const footnote = await safeTranslate(settings.footnote);
    const terms = [disclaimer, footnote].filter(Boolean).map(text => `<p>${text.replace(/\n/g, '<br/>')}</p>`).join('');
    currentY = renderHtmlBlock(doc, terms, margin, currentY, contentWidth, FONT, sizes, COLORS.textMed, bottomMargin);
  }

  const skippedImages: SkippedPdfImage[] = [];
  let photoCounter = 0;
  let embeddedCount = 0;
  if (includeImages) {
    const allItems = buildPdfImageItems(quote);
    const byKey = new Map(allItems.map(item => [item.key, item]));
    const entries = options?.imageSelection ? options.imageSelection.entries : allItems.map(item => ({ key: item.key, groupId: item.groupId }));
    let currentGroup: string | null = null;
    for (const entry of entries) {
      const photo = byKey.get(entry.key);
      if (!photo) continue;
      const photoIndex = photoCounter++;
      const image = photo.available ? await loadImage(photo.dataUrl) : null;
      if (!image || !image.width || !image.height) { skippedImages.push({ index: photoIndex, caption: photo.caption || photo.groupTitle, reason: 'Immagine non leggibile' }); continue; }
      const ratio = image.height / image.width;
      const width = Math.min(contentWidth, 108 / ratio);
      const height = width * ratio;
      const embedded = embedPhoto(photo.dataUrl, image, options?.imageOptimization);
      if (!embedded) { skippedImages.push({ index: photoIndex, caption: photo.caption || photo.groupTitle, reason: 'Formato immagine non supportato' }); continue; }
      if (currentGroup !== photo.groupId) {
        newPage();
        heading(await safeTranslate(photo.groupTitle), height + 10);
        currentGroup = photo.groupId;
      }
      reserve(height + 8);
      doc.addImage(embedded.data, embedded.format, margin + (contentWidth - width) / 2, currentY, width, height);
      currentY += height + 5;
      embeddedCount++;
      if (photo.caption) flow(await safeTranslate(photo.caption));
      currentY += 7;
    }
  }

  if (!hideFooterBanner) {
    const total = doc.getNumberOfPages();
    for (let page = 1; page <= total; page++) {
      doc.setPage(page);
      const footerY = pageHeight - 29;
      doc.setFillColor(...COLORS.accentLight).rect(0, footerY, pageWidth, 29, 'F');
      doc.setDrawColor(...COLORS.divider).setLineWidth(.3).line(margin, footerY, pageWidth - margin, footerY);
      if (qrDataUrl) doc.addImage(qrDataUrl, 'PNG', margin, footerY + 5, 17, 17);
      const x = qrDataUrl ? margin + 23 : margin;
      const width = pageWidth - margin - x;
      const footerLine = (text: string, y: number, style: 'normal' | 'bold', size = sizes.small) => {
        type(size, style, COLORS.textMed);
        const actualWidth = doc.getTextWidth(text);
        if (actualWidth > width) doc.setFontSize(Math.max(6, size * width / actualWidth));
        const lines: string[] = doc.splitTextToSize(text, width);
        const first = lines.length > 1 ? lines[0].slice(0, -2) + '…' : (lines[0] ?? '');
        doc.text(first, x, y);
      };
      const footer = companyFooterLines(settings);
      if (footer.name) footerLine(footer.name, footerY + 8, 'bold', sizes.body);
      if (footer.website) footerLine(footer.website, footerY + 14, 'normal');
      if (footer.contacts) footerLine(footer.contacts, footerY + 20, 'normal');
      type(sizes.footer, 'normal', COLORS.textMed)
        .text(translateLabel(lang, 'PAGE_OF', { page: String(page), total: String(total) }), pageWidth - margin, pageHeight - 4, { align: 'right' });
    }
  }

  throwIfAborted();
  skippedPdfImages.set(doc, skippedImages);
  embeddedPdfImages.set(doc, embeddedCount);
  untranslatedBlocks.set(doc, [...untranslated.values()]);
  return doc;
}

const untranslatedBlocks = new WeakMap<object, UntranslatedBlock[]>();
/** Blocks whose remote translation failed (timeout, network, bad response): shown untranslated or with local fallback. */
export const getUntranslatedBlocks = (doc: object): UntranslatedBlock[] => untranslatedBlocks.get(doc) ?? [];

const embeddedPdfImages = new WeakMap<object, number>();
/** Number of photos actually embedded in the given PDF. */
export const getEmbeddedPdfImageCount = (doc: object): number => embeddedPdfImages.get(doc) ?? 0;

const skippedPdfImages = new WeakMap<object, SkippedPdfImage[]>();
/** Photos that could not be embedded in the given PDF (empty when all were inserted). */
export const getSkippedPdfImages = (doc: object): SkippedPdfImage[] => skippedPdfImages.get(doc) ?? [];

/** Returns data jsPDF can embed natively, converting WebP/AVIF/rotated JPEG through canvas. */
function embedPhoto(dataUrl: string, image: HTMLImageElement, optimize?: { maxDimension: number; quality: number }): { data: string; format: 'JPEG' | 'PNG' } | null {
  const plan = planPdfImage(dataUrl);
  if (plan.detected === 'unknown') return null;
  if (optimize) {
    // Light copy for email: downscale and recompress; the stored original is untouched.
    try {
      const size = scaledSize(image.naturalWidth || image.width, image.naturalHeight || image.height, optimize.maxDimension);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size.width, size.height);
        ctx.drawImage(image, 0, 0, size.width, size.height);
        return { data: canvas.toDataURL('image/jpeg', optimize.quality), format: 'JPEG' };
      }
    } catch { /* fall through to the normal path */ }
  }
  if (!plan.convert && plan.pdfFormat) return { data: dataUrl, format: plan.pdfFormat };
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    if (plan.flattenWhite) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL(plan.target === 'PNG' ? 'image/png' : 'image/jpeg', 0.85), format: plan.target };
  } catch { return null; }
};