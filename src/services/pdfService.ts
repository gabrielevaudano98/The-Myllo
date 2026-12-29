/// <reference types="vite/client" />
import { discountError, isOptionalRow, quotePricing, totals, workLine } from '../domain/quote';
import { pricingLabels } from '../domain/pricing';
import { quotePricingIssue, roomRows } from '../domain/roomLines';
import { formatMoney, formatNumber, resolveLocale, unitSymbol } from '../domain/format';
import { companyFooterLines, composeContactLine } from "../domain/companyContact";
import { Quote, ClientInfo, CompanySettings, QuoteType } from "../../types";
import { beforeAfterPdfPage } from '../domain/beforeAfter';
import { placeOf, type ModulePlace } from '../domain/modules';
import { mapWords, richNote } from '../domain/richText';
import { loadImage, addFontFromUrl, fetchPdfFont, renderHtmlBlock } from './helpers';
import { translateLabel, translateHtml } from '../i18n/pdf';
import { publicRoomNote } from '../domain/roomNotes';
import { printedWorkSite } from '../domain/workSite';
import { withdrawalText } from '../legal/withdrawal';
import { translateHtmlRemote, isAbortError, TranslationAbortError } from './translation';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable/es';
import QRCode from 'qrcode';
import { resolveQrTarget } from "../domain/qrTarget";
import { scaledSize } from '../domain/emailAttachment';
import { buildPdfImageItems, RENDERING_GROUP_ID, type PdfImageSelection } from '../domain/pdfImages';
import { planPdfImage, type SkippedPdfImage } from '../utils/pdfImageFormat';
import { isValidLogo, logoPdfSize } from '../domain/companyLogo';
import { normalizePdfStyle, pdfPalette, PDF_LOGO_BOXES, type Rgb } from '../domain/pdfStyle';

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

export const generatePDF = async (quote: Quote, client: ClientInfo, settings: CompanySettings, options?: { hideFooter?: boolean, showDetails?: boolean, showImages?: boolean, excludeQr?: boolean, imageSelection?: PdfImageSelection, imageOptimization?: { maxDimension: number; quality: number };
  /** false: the professional's texts are printed as written (the customer page has no translation service). */
  translate?: boolean;
  /** Called with the empty document before anything is drawn (the settings preview records the drawing). */
  onDocument?: (doc: jsPDF) => void;
  /** Where each part starts and ends, in millimetres: the document step makes them clickable. */
  onBlock?: (id: string, edge: 'start' | 'end', page: number, y: number) => void } & PdfGenerationOptions): Promise<jsPDF> => {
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
  options?.onDocument?.(doc);

  const FONT = 'WorkSans';
  try {
    // Downloaded together, registered in a fixed order: the same document always gives the same bytes.
    await Promise.all(FONT_FILES.map(([file]) => fetchPdfFont(fontUrl(file))));
    for (const [file, style] of FONT_FILES) await addFontFromUrl(doc, fontUrl(file), file, FONT, style);
  } catch (error) {
    throw new PdfFontError(error);
  }

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  // Footer band (hairline + company/QR + page number) and the last baseline content may use.
  const footerTop = hideFooterBanner ? pageHeight - 14 : pageHeight - 25;
  const pageBottom = footerTop - 6;
  const bottomMargin = pageHeight - pageBottom;
  const continuationTop = 25;
  const sizes = { title: 28, h1: 11.5, h2: 11, body: 9.5, small: 8.5, label: 8, footer: 7.5 };

  // «Aspetto del PDF»: layout, colour, lettering and logo size. Without a saved style (or with the default one)
  // the document is the same as before the choice existed, byte for byte (tests/pdf-golden.test.mjs).
  const look = normalizePdfStyle(settings.pdfStyle);
  const COLORS = pdfPalette(look);
  const band = look.template === 'fascia';
  const minimal = look.template === 'essenziale';
  const side = look.template === 'laterale';
  const centered = look.template === 'centrato';
  const boxed = look.template === 'riquadri';
  const PT = 25.4 / 72;
  const lineHeight = (size: number, factor = 1.38) => size * PT * factor;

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
    if (!text || lang === 'it' || options?.translate === false) return Promise.resolve(text || '');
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

  const label = (key: string, replacements?: Record<string, string>) => translateLabel(lang, key, replacements);
  const numberLocale = resolveLocale(lang);
  // Keep (narrow) no-break spaces out of the PDF text so every embedded font renders them as a plain gap.
  const pdfText = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
  const amount = (value: number) => pdfText(formatMoney(value, numberLocale));
  const displayId = quote.quoteNumber || (quote.id || '').substring(0, 6).toUpperCase();
  const companyName = (settings.name || '').trim();
  const documentTitle = label('PREVENTIVO');
  const { subtotal, discount, totalCost } = totals(quote);
  const breakdown = quotePricing(quote);
  // #59: documents without `pricing` (0.0.3) keep exactly the old layout; `explicit` gates every addition.
  const explicit = breakdown.explicit;
  const priceLabels = pricingLabels(breakdown, lang, quote.pricing);
  const cents = (value: number) => amount(value / 100);
  const isoDay = (iso: string) => pdfText(new Date(`${iso}T00:00:00Z`).toLocaleDateString(numberLocale, { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }));

  try {
    doc.setProperties({ title: [documentTitle, displayId, client.name].filter(Boolean).join(' · '), subject: quote.subject || documentTitle, author: companyName, creator: 'Myllo' });
    doc.setLanguage?.(numberLocale as any);
  } catch { /* metadata is optional */ }

  let currentY = 18;
  const mark = (id: string, edge: 'start' | 'end') => options?.onBlock?.(id, edge, doc.getCurrentPageInfo().pageNumber, currentY);
  const newPage = () => { doc.addPage(); currentY = continuationTop; };
  const reserve = (height: number) => {
    if (currentY + height > pageBottom) newPage();
  };
  const type = (size: number, weight: 'normal' | 'bold', color = COLORS.ink) =>
    doc.setFont(FONT, weight).setFontSize(size).setTextColor(...color);
  const linesFor = (text: string, width: number, size: number, weight: 'normal' | 'bold') => {
    type(size, weight);
    return doc.splitTextToSize(pdfText(text), width) as string[];
  };
  const flow = (text: string, size = sizes.body, weight: 'normal' | 'bold' = 'normal', color = COLORS.ink, x = margin, width = contentWidth) => {
    const step = lineHeight(size);
    for (const line of linesFor(text, width, size, weight)) {
      reserve(step);
      type(size, weight, color).text(line, x, currentY);
      currentY += step;
    }
  };
  /** Text fitted on one line: shrinks the font down to `min` before cutting with an ellipsis. */
  const fitted = (text: string, size: number, weight: 'normal' | 'bold', width: number, min = 6.5) => {
    type(size, weight);
    const clean = pdfText(text);
    const measured = doc.getTextWidth(clean);
    if (measured <= width) return clean;
    const next = Math.max(min, size * width / measured);
    doc.setFontSize(next);
    if (doc.getTextWidth(clean) <= width) return clean;
    let cut = clean;
    while (cut.length > 1 && doc.getTextWidth(cut + '…') > width) cut = cut.slice(0, -1);
    return cut.trimEnd() + '…';
  };
  const rule = (y: number, color = COLORS.hairline, width = .25, x1 = margin, x2 = pageWidth - margin) =>
    doc.setDrawColor(...color).setLineWidth(width).line(x1, y, x2, y);
  // Georgia is the brand serif on screen; in the PDF the standard Times face stands in for it (no font file to
  // embed). Texts outside Latin-1 use Work Sans so every language renders.
  const serifSafe = (text: string) => /^[\x20-\x7e\xa0-\xff]+$/.test(text);
  const serifLines = (text: string, width: number, size: number, color = COLORS.ink) => {
    doc.setFont('times', 'bold').setFontSize(size).setTextColor(...color);
    return doc.splitTextToSize(pdfText(text), width) as string[];
  };
  const heading = (text: string, keepWith = 10) => {
    reserve(keepWith + 14);
    currentY += 2;
    if (side || centered || boxed) {
      const serif = look.font === 'tradizionale' && serifSafe(text);
      const x = centered ? pageWidth / 2 : boxed ? margin + 3 : margin;
      const width = contentWidth - (boxed ? 6 : 0);
      const color = side ? COLORS.petrol : COLORS.ink;
      const lines = serif ? serifLines(text, width, sizes.h1 + 1.5) : linesFor(text, width, sizes.h1, 'bold');
      const step = lineHeight(sizes.h1);
      if (boxed) doc.setFillColor(...COLORS.ivory).rect(margin, currentY - 5, contentWidth, lines.length * step + 2, 'F');
      doc.setTextColor(...color);
      for (const line of lines) { doc.text(line, x, currentY, { align: centered ? 'center' : 'left' }); currentY += step; }
      currentY -= 1.6;
      if (side) rule(currentY, COLORS.petrol, .4); else if (centered) rule(currentY);
      currentY += 5.5;
      return;
    }
    if (look.font === 'tradizionale' && serifSafe(text)) {
      for (const line of serifLines(text, contentWidth, sizes.h1 + 1.5)) { doc.text(line, margin, currentY); currentY += lineHeight(sizes.h1); }
    } else flow(text, sizes.h1, 'bold', COLORS.ink);
    currentY -= 1.6;
    rule(currentY);
    currentY += 5.5;
  };
  const smallLabel = (text: string, x: number, y: number, align: 'left' | 'right' = 'left') =>
    type(sizes.label, 'bold', COLORS.muted).text(pdfText(text), x, y, { align });

  // ---- Masthead: company on the left, document title and references on the right ----
  const rightWidth = 64;
  const rightEdge = pageWidth - margin;
  const leftWidth = contentWidth - rightWidth - 10;
  const serifTitle = look.font !== 'moderno' && serifSafe(documentTitle);
  const logo = isValidLogo(settings.logo) ? settings.logo : null;
  const logoSize = logo ? logoPdfSize(logo, PDF_LOGO_BOXES[look.logoSize]) : null;
  const drawLogo = (x: number, y: number) => {
    if (!logo || !logoSize) return false;
    try {
      doc.addImage(logo.dataUrl, logo.mime === 'image/png' ? 'PNG' : 'JPEG', x, y, logoSize.width, logoSize.height);
      return true;
    } catch { return false; /* an unreadable logo must never block the quote */ }
  };
  const logoReadable = () => {
    if (!logo) return false;
    try { doc.getImageProperties(logo.dataUrl); return true; } catch { return false; }
  };
  const nameSerif = look.font === 'tradizionale' && serifSafe(companyName);
  const nameLines = (width: number, size: number, color = COLORS.ink) =>
    nameSerif ? serifLines(companyName, width, size + 1.5, color) : (() => { const lines = linesFor(companyName, width, size, 'bold'); doc.setTextColor(...color); return lines; })();
  if (band) {
    // Full-width band: logo on a white plate (a logo drawn for white paper stays readable) and company name, title on the right.
    const plate = logoSize && logoReadable() ? { width: logoSize.width + 5, height: logoSize.height + 5 } : null;
    const nameX = margin + (plate ? plate.width + 5 : 0);
    const nameWidth = rightEdge - rightWidth - 4 - nameX;
    const lines = companyName ? nameLines(nameWidth, 13, COLORS.onFill) : [];
    const nameStep = lineHeight(13, 1.25);
    const bandHeight = Math.max(30, (plate?.height ?? 0) + 12, lines.length * nameStep + 14);
    doc.setFillColor(...COLORS.fill).rect(0, 0, pageWidth, bandHeight, 'F');
    if (plate) {
      const top = (bandHeight - plate.height) / 2;
      doc.setFillColor(255, 255, 255).rect(margin, top, plate.width, plate.height, 'F');
      drawLogo(margin + 2.5, top + 2.5);
    }
    if (companyName) nameLines(nameWidth, 13, COLORS.onFill).forEach((line, index) =>
      doc.text(line, nameX, bandHeight / 2 - (lines.length - 1) * nameStep / 2 + 1.7 + index * nameStep));
    doc.setFont(serifTitle ? 'times' : FONT, serifTitle ? 'normal' : 'bold').setFontSize(serifTitle ? sizes.title : 24).setTextColor(...COLORS.onFill)
      .text(documentTitle, rightEdge, bandHeight / 2 + 3.4, { align: 'right' });
    currentY = bandHeight + 9 - 18.5;
  } else if (!side && !centered && !boxed) {
    doc.setFont(serifTitle ? 'times' : FONT, serifTitle ? 'normal' : 'bold').setFontSize(look.font === 'moderno' ? 24 : sizes.title).setTextColor(...COLORS.petrol)
      .text(documentTitle, rightEdge, currentY + 7, { align: 'right' });
    if (!minimal) doc.setFillColor(...COLORS.ochre).rect(rightEdge - 16, currentY + 10.2, 16, .9, 'F');
  }
  /** Title of the newer layouts: shrinks when a translated title is longer than its space. */
  const titleAt = (x: number, y: number, size: number, width: number, align: 'left' | 'center', color: Rgb) => {
    doc.setFont(serifTitle ? 'times' : FONT, serifTitle ? 'normal' : 'bold').setFontSize(size).setTextColor(...color);
    const measured = doc.getTextWidth(documentTitle);
    if (measured > width) doc.setFontSize(size * width / measured);
    doc.text(documentTitle, x, y, { align });
  };
  const references: [string, string][] = [[label('DOCUMENT_NUMBER'), displayId], [label('DATE_LABEL'), quote.date || '']];
  if (explicit && breakdown.validUntil) references.push([label('VALID_UNTIL'), isoDay(breakdown.validUntil)]);
  // The alternative layout swaps the two columns: title and references on the left, company on the right.
  const companyX = side ? rightEdge : centered ? pageWidth / 2 : margin;
  const companyAlign = side ? 'right' as const : centered ? 'center' as const : 'left' as const;
  const refsInset = boxed ? 4 : 0;
  const refsLeft = side ? margin : rightEdge - rightWidth + refsInset;
  const refsRight = side ? margin + rightWidth : rightEdge - refsInset;
  const mastheadTop = currentY;
  if (side) titleAt(margin, currentY + 7, serifTitle ? 32 : 28, rightWidth + 16, 'left', COLORS.petrol);
  if (boxed) {
    doc.setFillColor(...COLORS.fill).rect(rightEdge - rightWidth, mastheadTop, rightWidth, 13, 'F');
    titleAt(rightEdge - rightWidth / 2, mastheadTop + 8.9, serifTitle ? 20 : 18, rightWidth - 8, 'center', COLORS.onFill);
  }
  let rightY = currentY + (boxed ? 19.5 : 18.5);
  if (!centered) for (const [name, value] of references) {
    if (!value) continue;
    const valueLines = linesFor(value, rightWidth - 24, sizes.body, 'bold');
    smallLabel(name, refsLeft, rightY);
    valueLines.forEach((line, index) => type(sizes.body, 'bold', COLORS.ink).text(line, refsRight, rightY + index * lineHeight(sizes.body), { align: 'right' }));
    rightY += valueLines.length * lineHeight(sizes.body) + 1.2;
  }

  let leftY = band ? currentY + 18.5 : currentY + 4.5;
  if (!band) {
    // Company logo (#45) at the left of the masthead; the company lines start below it. Without a valid logo nothing changes.
    const logoX = side ? rightEdge - (logoSize?.width ?? 0) : centered ? (pageWidth - (logoSize?.width ?? 0)) / 2 : margin;
    if (logoSize && drawLogo(logoX, currentY)) leftY = currentY + logoSize.height + 5;
    if (companyName) {
      for (const line of nameLines(centered ? contentWidth : leftWidth, 13)) {
        doc.text(line, companyX, leftY, { align: companyAlign });
        leftY += lineHeight(13, 1.25);
      }
      leftY += .8;
    }
  }
  const fiscal = [
    settings.vat?.trim() && `${label('VAT')} ${settings.vat.trim()}`,
    settings.cf?.trim() && settings.cf.trim() !== settings.vat?.trim() && `${label('FISCAL_CODE')} ${settings.cf.trim()}`,
  ].filter(Boolean).join('  ·  ');
  const companyLines = [
    settings.address?.trim(), settings.city?.trim(), fiscal,
    composeContactLine(settings), companyFooterLines(settings).website,
  ].filter(Boolean) as string[];
  for (const value of companyLines) {
    for (const line of linesFor(value, centered ? contentWidth : leftWidth, sizes.small, 'normal')) {
      type(sizes.small, 'normal', COLORS.muted).text(line, companyX, leftY, { align: companyAlign });
      leftY += lineHeight(sizes.small, 1.32);
    }
  }
  if (centered) {
    // Letterhead: company, double rule, then title and references on the page axis.
    leftY += 1;
    rule(leftY, COLORS.petrol, .7);
    rule(leftY + 1.2, COLORS.petrol, .2);
    titleAt(pageWidth / 2, leftY + 13, serifTitle ? sizes.title : 24, contentWidth, 'center', COLORS.petrol);
    rightY = leftY + 20.5;
    for (const [name, value] of references) {
      if (!value) continue;
      smallLabel(name, pageWidth / 2 - 2, rightY, 'right');
      for (const line of linesFor(value, contentWidth / 2 - 2, sizes.body, 'bold')) { type(sizes.body, 'bold', COLORS.ink).text(line, pageWidth / 2 + 2, rightY); rightY += lineHeight(sizes.body); }
    }
  }
  currentY = Math.max(leftY, rightY) + 2;
  if (boxed) doc.setDrawColor(...COLORS.fill).setLineWidth(.3).rect(rightEdge - rightWidth, mastheadTop, rightWidth, rightY - mastheadTop - 1.5);
  else if (minimal || band || centered) rule(currentY); else rule(currentY, COLORS.petrol, .4);
  currentY += boxed ? 5 : 8;

  // ---- Client and headline total ----
  const boxWidth = 70;
  const clientX = margin + (boxed ? 4 : 0);
  const clientWidth = contentWidth - boxWidth - (boxed ? 14 : 10);
  const clientPage = doc.getNumberOfPages();
  const blockTop = currentY;
  const cityLine = [client.zip, client.city, client.province && `(${client.province})`].filter(value => value && String(value).trim()).join(' ');
  smallLabel(label('CLIENT'), clientX, boxed ? currentY + 2 : currentY);
  currentY += boxed ? 7.2 : 5.2;
  for (const line of linesFor(client.name || '', clientWidth, 11.5, 'bold')) {
    type(11.5, 'bold', COLORS.ink).text(line, clientX, currentY);
    currentY += lineHeight(11.5, 1.25);
  }
  currentY += .6;
  for (const value of [client.address, cityLine, client.taxId && `${label('TAX_ID')} ${client.taxId}`].filter(Boolean) as string[]) {
    for (const line of linesFor(value, clientWidth, sizes.body, 'normal')) {
      type(sizes.body, 'normal', COLORS.muted).text(line, clientX, currentY);
      currentY += lineHeight(sizes.body, 1.3);
    }
  }
  // #62: only when set and different from the customer's address; notes only when marked. The
  // address is data and is never translated.
  const site = printedWorkSite(quote.workSite, client);
  const siteBlocks = [
    site.address && `${label('WORK_SITE')}: ${site.address}`,
    site.notes && `${label('WORK_SITE_NOTES')}: ${await safeTranslate(site.notes)}`,
  ].filter(Boolean) as string[];
  if (siteBlocks.length) currentY += 1.6;
  for (const value of siteBlocks) {
    for (const line of linesFor(value, clientWidth, sizes.body, 'normal')) {
      // Long notes can run past the first page.
      reserve(lineHeight(sizes.body, 1.3));
      type(sizes.body, 'normal', COLORS.ink).text(line, clientX, currentY);
      currentY += lineHeight(sizes.body, 1.3);
    }
  }
  const boxX = pageWidth - margin - boxWidth;
  const boxTop = blockTop - 5;
  const boxDetail = !explicit
    ? (discount > 0 ? `${label('SUBTOTAL')} ${amount(subtotal)}  ·  ${label('DISCOUNT')} − ${amount(discount)}` : '')
    : breakdown.vatCents !== null && priceLabels.vat
      ? `${label('TAXABLE')} ${cents(breakdown.netCents)}  ·  ${priceLabels.vat} ${cents(breakdown.vatCents)}`
      : breakdown.discountCents > 0 || breakdown.roundingCents !== 0
        ? `${label('LINES_SUBTOTAL')} ${cents(breakdown.subtotalCents)}  ·  ${label('DISCOUNT')} − ${cents(breakdown.discountCents - breakdown.roundingCents)}`
        : '';
  const boxHeight = boxDetail ? 29 : 24;
  const boxText = band ? { label: COLORS.onFillMuted, amount: COLORS.onFill } : { label: COLORS.muted, amount: COLORS.petrol };
  if (minimal) {
    rule(boxTop, COLORS.petrol, .4, boxX);
    rule(boxTop + boxHeight, COLORS.hairline, .25, boxX);
  } else {
    doc.setFillColor(...(band ? COLORS.fill : COLORS.ivory)).rect(boxX, boxTop, boxWidth, boxHeight, 'F');
    if (!band) doc.setFillColor(...COLORS.petrol).rect(boxX, boxTop, .9, boxHeight, 'F');
  }
  type(sizes.label, 'bold', boxText.label).text(pdfText(explicit ? priceLabels.total : label('NET_TOTAL')), boxX + 6, boxTop + 7, { align: 'left' });
  const headline = fitted(amount(totalCost), 18, 'bold', boxWidth - 12);
  doc.setTextColor(...boxText.amount).text(headline, boxX + 6, boxTop + 16.5);
  if (boxDetail) {
    const detail = fitted(boxDetail, sizes.label, 'normal', boxWidth - 12, 5.5);
    doc.setTextColor(...boxText.label).text(detail, boxX + 6, boxTop + 23.5);
  }
  if (boxed && doc.getNumberOfPages() === clientPage) {
    // One frame around the customer, as tall as its text; a customer block that runs over the page has none.
    const bottom = Math.max(currentY - 1.5, boxTop + boxHeight);
    doc.setDrawColor(...COLORS.rule).setLineWidth(.25).rect(margin, boxTop, contentWidth - boxWidth - 4, bottom - boxTop);
    currentY = bottom;
  }
  currentY = Math.max(currentY, boxTop + boxHeight) + (boxed ? 9 : 6);

  if (quote.subject) {
    reserve(16);
    smallLabel(label('SUBJECT'), margin, currentY);
    currentY += 5.4;
    flow(await safeTranslate(quote.subject), sizes.h2, 'bold', COLORS.ink);
    currentY += 3;
  }

  // Clauses, before the prices or at the end as the professional chose for each one.
  const clauses = async (place: ModulePlace, title: string) => {
    const mods = (quote.customModules ?? []).filter(mod => placeOf(mod) === place);
    if (!mods.length) return;
    heading(title);
    for (const mod of mods) {
      reserve(13);
      mark(`text:${mod.id}`, 'start');
      if (mod.title) { flow(await safeTranslate(mod.title), sizes.body + .5, 'bold', COLORS.ink); currentY += .6; }
      const contentHtml = await mapWords(mod.content, safeTranslate);
      currentY = renderHtmlBlock(doc, contentHtml, margin, currentY, contentWidth, FONT, sizes, COLORS.ink, bottomMargin);
      mark(`text:${mod.id}`, 'end');
      currentY += 5;
    }
  };
  mark('job', 'end');
  await clauses('start', label('DESCRIPTION_WORKS'));
  mark('place:start', 'end');

  // ---- Price table: one section per room (interiors) or one list (other quotes) ----
  reserve(38);
  mark('works', 'start');
  heading(label('ECONOMIC_DETAIL'), 24);
  const right = { halign: 'right' as const };
  const tableHead = [[
    { content: label('TABLE_DESCR') },
    { content: label('TABLE_QTY'), styles: right },
    { content: label('TABLE_UOM'), styles: { halign: 'center' as const } },
    { content: label('TABLE_UNIT_PRICE'), styles: right },
    { content: label('TABLE_AMOUNT'), styles: right },
  ]];
  const NUMERIC_WIDTHS = [20, 13, 27, 28];
  const descriptionWidth = contentWidth - NUMERIC_WIDTHS.reduce((sum, width) => sum + width, 0);
  const cellPadding = { top: 2.3, bottom: 2.3, left: 1.6, right: 1.6 };
  const DETAIL_SIZE = 8;
  const detailStep = lineHeight(DETAIL_SIZE, 1.3);

  const tableBody: any[] = [];
  // Secondary line under the description (paint type, item title): drawn by hand in a smaller muted type.
  const details = new Map<number, string[]>();
  const formatLine = (line: { price: number; billing: string; qty: number; amountCents: number }) => {
    const unit = line.billing === 'per_sqm' ? 'mq' : line.billing === 'per_hour' ? 'h' : 'un';
    const shownUnit = line.billing === 'per_m' ? label('UOM_M') : line.billing === 'per_piece' ? label('UOM_PIECE') : localizeUnit(unit);
    return [pdfText(formatNumber(line.qty, numberLocale)), shownUnit, pdfText(formatMoney(line.price, numberLocale, 12)), amount(line.amountCents / 100)];
  };
  // Optional rows (#59) are printed apart, after the totals; a 0.0.3 document has none.
  const optionalRows: { name: string; detail: string; line: Parameters<typeof formatLine>[0] }[] = [];
  const pushRow = (name: string, detail: string | undefined, line: Parameters<typeof formatLine>[0]) => {
    if (showDetailsColumn && detail && detail.trim() && detail.trim() !== '-') {
      details.set(tableBody.length, linesFor(detail.trim(), descriptionWidth - cellPadding.left - cellPadding.right, DETAIL_SIZE, 'normal'));
    }
    tableBody.push([pdfText(name), ...formatLine(line)]);
  };

  if (quote.type === QuoteType.INTERNI) {
    for (const room of quote.rooms ?? []) {
      const translatedRoomName = await safeTranslate(room.name);
      const { rows, totalCents } = roomRows(room);
      const section = { fontStyle: 'bold', fontSize: 10, textColor: COLORS.ink, cellPadding: { ...cellPadding, top: 5.2, bottom: 2.2 }, lineColor: COLORS.rule, lineWidth: boxed ? .2 : { bottom: .3 } };
      tableBody.push([
        { content: pdfText(translatedRoomName || ''), colSpan: 4, styles: section },
        { content: amount(totalCents / 100), styles: { ...section, halign: 'right' } },
      ]);
      // Rows, quantities and units come from the shared domain so the PDF matches the editor.
      for (const row of rows) {
        let rowLabel = await safeTranslate(row.name);
        let detail = '';
        if (row.kind === 'paint') {
          if (row.surface) rowLabel += ' · ' + label(row.surface === 'walls' ? 'WALLS' : 'CEILING');
          const paintType = row.surface === 'ceiling' ? room.ceilingPaintType || room.paintType : room.paintType;
          detail = await safeTranslate(paintType || '');
        }
        if (isOptionalRow(row)) optionalRows.push({ name: `${translatedRoomName ? `${translatedRoomName} · ` : ''}${rowLabel}`, detail, line: row });
        else pushRow(rowLabel, detail, row);
      }
      // Only the reviewed client note is exported; internal notes never reach the PDF or the translator (#80).
      const clientNote = publicRoomNote(room);
      if (clientNote) {
        tableBody.push([{ content: pdfText(await safeTranslate(clientNote)), colSpan: 5, styles: { fontSize: DETAIL_SIZE + .5, textColor: COLORS.muted, cellPadding: { ...cellPadding, top: 1.6 } } }]);
      }
    }
  } else {
    for (const item of (quote.workItems || [])) {
      const translatedWorkName = await safeTranslate(item.name);
      const translatedWorkTitle = await safeTranslate(item.title || '');
      if (isOptionalRow(item)) optionalRows.push({ name: translatedWorkName || label('WORK_ITEM'), detail: translatedWorkTitle, line: workLine(item) });
      else pushRow(translatedWorkName || label('WORK_ITEM'), translatedWorkTitle, workLine(item));
    }
  }

  const drawTable = (body: any[]) => autoTable(doc, {
    startY: currentY,
    head: tableHead,
    body,
    theme: 'plain',
    styles: { font: FONT, fontSize: 9, cellPadding, textColor: COLORS.ink, valign: 'top', overflow: 'linebreak', lineColor: boxed ? COLORS.rule : COLORS.hairline, lineWidth: boxed ? .2 : { bottom: .2 } },
    headStyles: band
      ? { font: FONT, fontStyle: 'bold', fontSize: sizes.label, textColor: COLORS.onFill, fillColor: COLORS.fill, lineWidth: 0, cellPadding: { ...cellPadding, top: 2, bottom: 2 } }
      : side || boxed
      ? { font: FONT, fontStyle: 'bold', fontSize: sizes.label, textColor: COLORS.petrol, fillColor: COLORS.ivory, ...(side ? { lineWidth: 0 } : {}), cellPadding: { ...cellPadding, top: 2, bottom: 2 } }
      : { font: FONT, fontStyle: 'bold', fontSize: sizes.label, textColor: COLORS.muted, fillColor: false as any, lineColor: minimal ? COLORS.rule : COLORS.petrol, lineWidth: centered ? { top: .35, bottom: .35 } : { bottom: minimal ? .25 : .35 }, cellPadding: { ...cellPadding, top: 1.4, bottom: 2 } },
    columnStyles: {
      0: { cellWidth: descriptionWidth },
      1: { cellWidth: NUMERIC_WIDTHS[0], halign: 'right' },
      2: { cellWidth: NUMERIC_WIDTHS[1], halign: 'center' },
      3: { cellWidth: NUMERIC_WIDTHS[2], halign: 'right' },
      4: { cellWidth: NUMERIC_WIDTHS[3], halign: 'right' },
    },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
    margin: { left: margin, right: margin, top: continuationTop, bottom: bottomMargin },
    didParseCell: data => {
      if (data.section !== 'body' || data.column.index !== 0) return;
      const lines = details.get(data.row.index);
      if (!lines) return;
      const padding = data.cell.styles.cellPadding as typeof cellPadding;
      data.cell.styles.cellPadding = { ...padding, bottom: padding.bottom + lines.length * detailStep + .4 };
    },
    didDrawCell: data => {
      if (data.section !== 'body' || data.column.index !== 0) return;
      const lines = details.get(data.row.index);
      if (!lines) return;
      const textLines = Array.isArray(data.cell.text) ? data.cell.text.length : 1;
      let y = data.cell.y + cellPadding.top + textLines * lineHeight(9, 1.15) + .4 + detailStep * .8;
      for (const line of lines) {
        type(DETAIL_SIZE, 'normal', COLORS.muted).text(line, data.cell.x + cellPadding.left, y);
        y += detailStep;
      }
    },
  });
  drawTable(tableBody);

  currentY = (doc as any).lastAutoTable.finalY + 6;
  mark('works', 'end');

  // ---- Totals: right column, aligned with the amount column ----
  const totalsWidth = 84;
  const totalsX = pageWidth - margin - totalsWidth;
  const pctText = (pct: number) => pdfText(pct.toLocaleString(numberLocale, { maximumFractionDigits: 4 }));
  const totalRows: [string, string][] = !explicit ? [
    [label('SUBTOTAL'), amount(subtotal)],
    ...(discount > 0 ? [[label('DISCOUNT'), `− ${amount(discount)}`] as [string, string]] : []),
  ] : [
    [label('LINES_SUBTOTAL'), cents(breakdown.subtotalCents)],
    ...(breakdown.discountCents > 0
      ? [[breakdown.discountPct !== null ? `${label('DISCOUNT')} ${pctText(breakdown.discountPct)}%` : label('DISCOUNT'), `− ${cents(breakdown.discountCents)}`] as [string, string]] : []),
    ...(breakdown.roundingCents !== 0 ? [[label('ROUNDING'), `− ${cents(-breakdown.roundingCents)}`] as [string, string]] : []),
    ...(breakdown.vatCents !== null && priceLabels.vat
      ? [[label('TAXABLE'), cents(breakdown.netCents)], [priceLabels.vat, cents(breakdown.vatCents)]] as [string, string][] : []),
  ];
  // VAT: the domain holds no rate, so the document states the amounts are net of VAT unless the
  // professional's own conditions or notes already say how VAT is handled.
  // With explicit pricing the VAT treatment is always printed (#59).
  const vatStated = !explicit && /\b(iva|vat|tva|mwst|ust)\b/i.test([settings.disclaimer, settings.footnote, quote.notes].filter(Boolean).join(' '));
  const vatNote = explicit ? priceLabels.vatNote : label('VAT_EXCLUDED');
  const noteLines = explicit && vatNote && breakdown.vatMode === 'forfettario' ? linesFor(vatNote, totalsWidth, sizes.label, 'normal') : [];
  const paymentRows: [string, string][] = explicit && breakdown.depositCents !== null && breakdown.balanceCents !== null ? [
    [quote.pricing?.payment?.depositLabel?.trim() || (breakdown.depositPct !== null ? label('DEPOSIT_PCT', { pct: pctText(breakdown.depositPct) }) : label('DEPOSIT')), cents(breakdown.depositCents)],
    [quote.pricing?.payment?.balanceLabel?.trim() || label('BALANCE'), cents(breakdown.balanceCents)],
  ] : [];
  const totalsHeight = totalRows.length * 6 + 16 + (vatStated ? 0 : 5) + noteLines.length * lineHeight(sizes.label, 1.3) + (paymentRows.length ? paymentRows.length * 6 + 4 : 0);
  if (currentY + totalsHeight > pageBottom) {
    // The totals never sit alone at the top of a page without a title.
    newPage();
    heading(label('SUMMARY'), totalsHeight);
  }
  mark('totals', 'start');
  for (const [name, value] of totalRows) {
    type(sizes.body, 'normal', COLORS.muted).text(fitted(name, sizes.body, 'normal', totalsWidth * .5), totalsX, currentY);
    const shown = fitted(value, sizes.body, 'bold', totalsWidth * .48);
    doc.setTextColor(...COLORS.ink).text(shown, pageWidth - margin - cellPadding.right, currentY, { align: 'right' });
    currentY += 6;
  }
  currentY -= 2;
  rule(currentY, COLORS.petrol, .5, totalsX, pageWidth - margin);
  currentY += 8;
  type(10.5, 'bold', COLORS.ink).text(fitted(explicit ? priceLabels.total : label('NET_TOTAL'), 10.5, 'bold', totalsWidth * .42), totalsX, currentY);
  const finalValue = fitted(amount(totalCost), 16, 'bold', totalsWidth * .56);
  doc.setTextColor(...COLORS.petrol).text(finalValue, pageWidth - margin - cellPadding.right, currentY, { align: 'right' });
  if (noteLines.length) {
    // The forfettario wording is a legal text: printed in full, as written, in every language.
    currentY += 5;
    for (const line of noteLines) {
      type(sizes.label, 'normal', COLORS.muted).text(line, pageWidth - margin - cellPadding.right, currentY, { align: 'right' });
      currentY += lineHeight(sizes.label, 1.3);
    }
    currentY -= lineHeight(sizes.label, 1.3);
  } else if (!vatStated && vatNote) {
    currentY += 5;
    type(sizes.label, 'normal', COLORS.muted).text(fitted(vatNote, sizes.label, 'normal', totalsWidth), pageWidth - margin - cellPadding.right, currentY, { align: 'right' });
  }
  if (paymentRows.length) {
    currentY += 4;
    rule(currentY, COLORS.hairline, .25, totalsX, pageWidth - margin);
    currentY += 5;
    for (const [name, value] of paymentRows) {
      type(sizes.body, 'normal', COLORS.muted).text(fitted(name, sizes.body, 'normal', totalsWidth * .6), totalsX, currentY);
      const shown = fitted(value, sizes.body, 'bold', totalsWidth * .38);
      doc.setTextColor(...COLORS.ink).text(shown, pageWidth - margin - cellPadding.right, currentY, { align: 'right' });
      currentY += 6;
    }
    currentY -= 6;
  }
  currentY += 7;
  mark('totals', 'end');

  const instalments = explicit ? quote.pricing?.payment?.instalments?.trim() : '';
  if (instalments) {
    reserve(12);
    smallLabel(label('INSTALMENTS'), margin, currentY);
    currentY += 5;
    flow(await safeTranslate(instalments), sizes.body, 'normal', COLORS.ink);
    currentY += 4;
  }

  if (optionalRows.length) {
    heading(label('OPTIONAL_ITEMS'), 24);
    flow(label('OPTIONAL_NOTE'), sizes.small, 'normal', COLORS.muted);
    currentY += 2;
    tableBody.length = 0;
    details.clear();
    for (const row of optionalRows) pushRow(row.name, row.detail, row.line);
    drawTable(tableBody);
    currentY = (doc as any).lastAutoTable.finalY + 8;
  }

  const plainBlock = async (text: string) => {
    const translated = await safeTranslate(text);
    currentY = renderHtmlBlock(doc, translated.replace(/\n/g, '<br/>'), margin, currentY, contentWidth, FONT, sizes, COLORS.ink, bottomMargin);
    currentY += 5;
  };

  if (settings.bankInfo?.trim()) {
    heading(label('PAYMENT'));
    // Bank details are data, never translated.
    for (const line of settings.bankInfo.trim().split(/\n+/)) flow(line, sizes.body, 'normal', COLORS.ink);
    currentY += 5;
  }

  await clauses('end', label('MORE_INFO'));
  mark('place:end', 'end');

  const formattedNotes = quote.notesHtml && richNote(quote.notes, quote.notesHtml) === quote.notesHtml ? quote.notesHtml : '';
  if (quote.notes || formattedNotes) {
    reserve(24);
    mark('notes', 'start');
    heading(label('NOTES'));
    if (formattedNotes) {
      currentY = renderHtmlBlock(doc, await mapWords(formattedNotes, safeTranslate), margin, currentY, contentWidth, FONT, sizes, COLORS.ink, bottomMargin);
      currentY += 5;
    } else await plainBlock(quote.notes!);
    mark('notes', 'end');
  }

  if (settings.disclaimer || settings.footnote) {
    heading(label('TERMS'));
    const disclaimer = await safeTranslate(settings.disclaimer);
    const footnote = await safeTranslate(settings.footnote);
    const terms = [disclaimer, footnote].filter(Boolean).map(text => `<p>${text.replace(/\n/g, '<br/>')}</p>`).join('');
    currentY = renderHtmlBlock(doc, terms, margin, currentY, contentWidth, FONT, sizes, COLORS.ink, bottomMargin);
    currentY += 2;
  }

  // Documents where the company said who the customer is: where to read the privacy notice and, for a private
  // customer, the right of withdrawal (own page after the signature). Older documents are unchanged.
  const companyEmail = settings.email?.trim() ?? '';
  if (quote.clientKind && companyName) {
    currentY += 2;
    flow(label('PRIVACY_NOTE', { company: companyName, contact: companyEmail || settings.phone?.trim() || companyName }), sizes.small, 'normal', COLORS.muted);
    currentY += 2;
  }
  const withdrawal = quote.clientKind === 'consumer'
    ? withdrawalText(lang, { name: companyName, address: [settings.address?.trim(), settings.city?.trim()].filter(Boolean).join(', '), email: companyEmail }, displayId)
    : null;

  // ---- Acceptance: date and client signature, kept together on one page ----
  currentY += 2.5;
  reserve(withdrawal ? 28 : 22);
  smallLabel(label('ACCEPTANCE'), margin, currentY);
  currentY += 5;
  flow(label('ACCEPTANCE_TEXT'), sizes.body, 'normal', COLORS.ink);
  if (withdrawal) flow(withdrawal.before, sizes.body, 'normal', COLORS.ink);
  currentY += 9;
  const dateWidth = 52;
  rule(currentY, COLORS.rule, .3, margin, margin + dateWidth);
  rule(currentY, COLORS.rule, .3, margin + dateWidth + 14, pageWidth - margin);
  type(sizes.label, 'normal', COLORS.muted).text(label('SIGN_DATE'), margin, currentY + 4.5);
  doc.text(label('SIGNATURE'), margin + dateWidth + 14, currentY + 4.5);
  currentY += 10;

  if (withdrawal) {
    newPage();
    heading(withdrawal.title);
    for (const paragraph of withdrawal.paragraphs) { flow(paragraph); currentY += 2; }
    heading(withdrawal.formTitle, 60);
    flow(withdrawal.formIntro);
    currentY += 5;
    for (const field of withdrawal.formFields) {
      reserve(9);
      type(sizes.small, 'normal', COLORS.muted).text(field, margin, currentY);
      rule(currentY + .8, COLORS.rule, .3, margin + 66);
      currentY += 9;
    }
    heading(withdrawal.earlyTitle, 32);
    doc.setDrawColor(...COLORS.ink).setLineWidth(.3).rect(margin, currentY - 3, 3.6, 3.6);
    flow(withdrawal.early, sizes.body, 'normal', COLORS.ink, margin + 7, contentWidth - 7);
    currentY += 9;
    rule(currentY, COLORS.rule, .3);
    type(sizes.label, 'normal', COLORS.muted).text(withdrawal.signature, margin, currentY + 4.5);
    currentY += 10;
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

    // «Prima e dopo» (#61): one comparison per row, only when both photos can be printed.
    const comparison = beforeAfterPdfPage(quote);
    const gutter = 8;
    const column = (contentWidth - gutter) / 2;
    let started = false;
    let previousGroup: string | null = null;
    for (const row of comparison?.rows ?? []) {
      const sides = [];
      for (const [photo, caption] of [[row.before, label('BEFORE')], [row.after, label('AFTER')]] as const) {
        const image = await loadImage(photo.dataUrl);
        const embedded = image?.width && image.height ? embedPhoto(photo.dataUrl, image, options?.imageOptimization) : null;
        if (!image || !embedded) { skippedImages.push({ index: photoCounter++, caption: `${caption}: ${photo.label}`, reason: 'Immagine non leggibile' }); continue; }
        const scale = Math.min(column / image.width, 100 / image.height);
        sides.push({ embedded, caption, width: image.width * scale, height: image.height * scale });
      }
      if (sides.length < 2) continue;
      const height = Math.max(...sides.map(side => side.height));
      if (!started) { newPage(); heading(label('BEFORE_AFTER'), height + 16); started = true; }
      reserve(height + 22);
      if (row.before.groupId !== RENDERING_GROUP_ID && previousGroup !== row.before.groupId) { flow(await safeTranslate(row.groupLabel), sizes.body, 'bold', COLORS.ink); currentY += 1.5; previousGroup = row.before.groupId; }
      sides.forEach((side, index) => {
        const x = margin + index * (column + gutter);
        smallLabel(side.caption, x, currentY);
        doc.addImage(side.embedded.data, side.embedded.format, x, currentY + 2, side.width, side.height);
      });
      currentY += height + 11;
    }
  }

  // ---- Running header (continuation pages) and footer (every page) ----
  const total = doc.getNumberOfPages();
  const reference = [documentTitle, displayId].filter(Boolean).join(' ');
  const pageLabel = (page: number) => label('PAGE_OF', { page: String(page), total: String(total) });
  const footer = companyFooterLines(settings);
  for (let page = 1; page <= total; page++) {
    doc.setPage(page);
    if (side) doc.setFillColor(...COLORS.fill).rect(0, 0, 7, pageHeight, 'F');
    if (page > 1) {
      if (band) doc.setFillColor(...COLORS.fill).rect(0, 0, pageWidth, 4, 'F');
      const refText = [reference, quote.date].filter(Boolean).join('  ·  ');
      type(sizes.label, 'normal', COLORS.muted);
      const refWidth = Math.min(doc.getTextWidth(pdfText(refText)), contentWidth * .5);
      if (companyName) doc.text(fitted(companyName, sizes.label, 'bold', contentWidth - refWidth - 8), margin, 13);
      doc.text(fitted(refText, sizes.label, 'normal', contentWidth * .5), pageWidth - margin, 13, { align: 'right' });
      rule(15.5);
    }
    rule(footerTop);
    const pageWidthText = (() => { type(sizes.footer, 'normal'); return doc.getTextWidth(pageLabel(page)); })();
    if (hideFooterBanner) {
      const left = [companyName, reference].filter(Boolean).join('  ·  ');
      if (left) type(sizes.footer, 'normal', COLORS.muted).text(fitted(left, sizes.footer, 'normal', contentWidth - pageWidthText - 8), margin, footerTop + 5.5);
      type(sizes.footer, 'normal', COLORS.muted).text(pageLabel(page), pageWidth - margin, footerTop + 5.5, { align: 'right' });
      continue;
    }
    const qrSize = 15;
    if (qrDataUrl) doc.addImage(qrDataUrl, 'PNG', margin - 1, footerTop + 3, qrSize, qrSize);
    const x = qrDataUrl ? margin + qrSize + 3 : margin;
    const width = pageWidth - margin - x - Math.max(pageWidthText, 30) - 8;
    if (footer.name) type(sizes.label, 'bold', COLORS.ink).text(fitted(footer.name, sizes.label, 'bold', width), x, footerTop + 7);
    if (footer.website) type(sizes.footer, 'normal', COLORS.muted).text(fitted(footer.website, sizes.footer, 'normal', width), x, footerTop + 11);
    if (footer.contacts) type(sizes.footer, 'normal', COLORS.muted).text(fitted(footer.contacts, sizes.footer, 'normal', width), x, footerTop + 15);
    type(sizes.footer, 'normal', COLORS.muted).text(pageLabel(page), pageWidth - margin, footerTop + 7, { align: 'right' });
    if (reference) doc.text(fitted(reference, sizes.footer, 'normal', 40), pageWidth - margin, footerTop + 11, { align: 'right' });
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