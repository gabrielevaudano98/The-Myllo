import { Quote, ClientInfo, CompanySettings, QuoteType } from "../types";
import { loadImage, addFontFromUrl, renderHtmlBlock } from './helpers';
import { translateLabel, translateHtml } from '../i18n/pdf';
import { translateHtmlViaGemini } from './translation';

/* global jspdf */

declare const jspdf: any;

export const generatePDF = async (quote: Quote, client: ClientInfo, settings: CompanySettings, options?: { hideFooter?: boolean, showDetails?: boolean, showImages?: boolean }): Promise<any | undefined> => {
  if (typeof jspdf === 'undefined') {
    alert("Errore: Libreria PDF non caricata.");
    return undefined;
  }

  const lang = (quote.pdfLanguage || client.pdfLanguage || settings.pdfLanguage || 'it') as string;
  const hideFooterBanner = options?.hideFooter || false;
  const showDetailsColumn = options?.showDetails !== false;
  const includeImages = options?.showImages !== false;

  const { jsPDF } = jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  await Promise.all([
    addFontFromUrl(doc, '/assets/fonts/ComicNeue-Regular.ttf', 'ComicNeue-Regular.ttf', 'ComicNeue', 'normal'),
    addFontFromUrl(doc, '/assets/fonts/ComicNeue-Bold.ttf', 'ComicNeue-Bold.ttf', 'ComicNeue', 'bold')
  ]).catch(() => { });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  const FONT = 'ComicNeue';
  const sizes = { title: 22, h1: 14, h2: 12, body: 9.5, small: 8, footer: 7 };

  const COLORS = {
    primary: [15, 23, 42],
    accent: [140, 169, 136], 
    accentLight: [237, 243, 236],
    textMed: [71, 85, 105],
    divider: [203, 213, 225]
  };

  const rawLogo = await loadImage('/assets/logo-preventivo.png');
  let whiteLogoUrl: string | null = null;

  if (rawLogo) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = rawLogo.width;
      canvas.height = rawLogo.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(rawLogo, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        whiteLogoUrl = canvas.toDataURL('image/png');
      }
    } catch (e) { console.warn("Logo processing failed", e); }
  }

  let qrDataUrl: string | null = null;
  if (!hideFooterBanner) {
    try {
      const site = settings.website || '';
      if (site && (globalThis as any).QRCode) {
        qrDataUrl = await new Promise<string>((resolve) => {
          (globalThis as any).QRCode.toDataURL(site, { width: 150, margin: 1 }, (_err: any, url: string) => resolve(url));
        });
      }
    } catch { qrDataUrl = null; }
  }

  const isItalian = (l?: string) => {
    if (!l) return true;
    const v = l.toLowerCase();
    return v === 'it' || v === 'italiano' || v.startsWith('it');
  };

  const safeTranslate = async (text: string | undefined): Promise<string> => {
    if (!text) return '';
    if (isItalian(lang)) return text;
    const looksLikeHtml = /<[^>]+>/g.test(text);
    try {
      const translated = await translateHtmlViaGemini(looksLikeHtml ? text : `<p>${text}</p>`, lang);
      if (!looksLikeHtml) {
        try {
          if (typeof DOMParser !== 'undefined') {
            const parser = new DOMParser();
            const doc = parser.parseFromString(translated, 'text/html');
            return (doc.body.textContent || '').trim();
          }
          return translated.replace(/<\/?[^>]+(>|$)/g, "").trim();
        } catch {
          return translated.replace(/<\/?[^>]+(>|$)/g, "").trim();
        }
      }
      return translated;
    } catch (e) {
      try { return translateHtml(text, lang); } catch { return text; }
    }
  };

  const localizeUnit = (u: string | undefined) => {
    if (!u) return '';
    const code = u.toLowerCase();
    if (code === 'mq' || code === 'm²' || code === 'sqm') {
      switch (lang) {
        case 'it': return 'mq';
        case 'en': return 'sqm';
        default: return 'm²';
      }
    }
    if (code === 'h' || code === 'ore') return 'h';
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

  // Header Banner
  doc.setFillColor(...COLORS.accent);
  doc.rect(0, 0, pageWidth, 65, 'F');
  let currentY = 18; 

  if (whiteLogoUrl && rawLogo) {
    const maxWidth = 81; 
    const maxHeight = 44;
    const ratio = rawLogo.height / rawLogo.width;
    let finalW = maxWidth;
    let finalH = finalW * ratio;
    if (finalH > maxHeight) { finalH = maxHeight; finalW = finalH / ratio; }
    doc.addImage(whiteLogoUrl, 'PNG', margin, currentY - 4, finalW, finalH);
  }

  doc.setFont(FONT, 'bold').setFontSize(sizes.title).setTextColor(255, 255, 255);
  doc.text(translateLabel(lang, 'PREVENTIVO'), pageWidth - margin, currentY + 12, { align: 'right' });
  const displayId = quote.quoteNumber || (quote.id || '').substring(0, 6).toUpperCase();
  doc.setFont(FONT, 'normal').setFontSize(sizes.body).setTextColor(255, 255, 255);
  doc.text(`${translateLabel(lang, 'DOCUMENT_NUMBER')}: ${displayId}`, pageWidth - margin, currentY + 20, { align: 'right' });
  doc.text(`${translateLabel(lang, 'DATE_LABEL')}: ${quote.date || ''}`, pageWidth - margin, currentY + 25, { align: 'right' });

  // Address Section
  currentY = 75;
  doc.setFont(FONT, 'bold').setFontSize(8).setTextColor(...COLORS.accent);
  doc.text(translateLabel(lang, 'SUPPLIER'), margin, currentY);
  doc.setFont(FONT, 'bold').setFontSize(10).setTextColor(...COLORS.primary);
  doc.text(settings.name || '', margin, currentY + 5);
  doc.setFont(FONT, 'normal').setFontSize(sizes.body).setTextColor(...COLORS.textMed);
  let senderY = currentY + 10;
  if (settings.address) { doc.text(settings.address, margin, senderY); senderY += 5; }
  if (settings.city) { doc.text(settings.city, margin, senderY); senderY += 5; }
  if (settings.vat) { doc.text(`P.IVA: ${settings.vat}`, margin, senderY); senderY += 5; }

  const rightX = margin + ((contentWidth - 10) / 2) + 10;
  doc.setFont(FONT, 'bold').setFontSize(8).setTextColor(...COLORS.accent);
  doc.text(translateLabel(lang, 'CLIENT'), rightX, currentY);
  doc.setFont(FONT, 'bold').setFontSize(11).setTextColor(...COLORS.primary);
  doc.text(client.name || '', rightX, currentY + 5.5);
  doc.setFont(FONT, 'normal').setFontSize(sizes.body).setTextColor(...COLORS.textMed);
  let clientY = currentY + 11;
  if (client.address) { doc.text(client.address, rightX, clientY); clientY += 5; }
  const cityLine = `${client.zip || ''} ${client.city || ''} ${client.province ? `(${client.province})` : ''}`.trim();
  if (cityLine) { doc.text(cityLine, rightX, clientY); clientY += 5; }
  if (client.taxId) { doc.text(`C.F./P.IVA: ${client.taxId}`, rightX, clientY); }

  currentY = Math.max(senderY, clientY) + 15;

  // Subject
  if (quote.subject) {
    const boxHeight = 15;
    doc.setFillColor(...COLORS.accentLight);
    doc.rect(margin, currentY, contentWidth, boxHeight, 'F');
    doc.setFillColor(...COLORS.accent);
    doc.rect(margin, currentY, 1.8, boxHeight, 'F');
    doc.setFont(FONT, 'bold').setFontSize(10).setTextColor(...COLORS.primary);
    const translatedSubject = await safeTranslate(quote.subject);
    doc.text(`${translateLabel(lang, 'SUBJECT')}: ${translatedSubject}`, margin + 5, currentY + 9);
    currentY += boxHeight + 18;
  }

  // Work Description (Modules)
  if (quote.customModules && quote.customModules.length > 0) {
    doc.setFont(FONT, 'bold').setFontSize(sizes.h1).setTextColor(...COLORS.accent);
    doc.text(translateLabel(lang, 'DESCRIPTION_WORKS'), margin, currentY);
    doc.setDrawColor(...COLORS.accent);
    doc.setLineWidth(0.6);
    doc.line(margin, currentY + 2, margin + 25, currentY + 2);
    currentY += 12;

    for (const mod of quote.customModules) {
      if (currentY > pageHeight - 50) { doc.addPage(); currentY = 25; }
      if (mod.title) {
        const translatedTitle = await safeTranslate(mod.title);
        doc.setFont(FONT, 'bold').setFontSize(sizes.body + 0.5).setTextColor(...COLORS.primary);
        doc.text(translatedTitle, margin, currentY);
        currentY += 5.5;
      }
      const contentHtml = await safeTranslate(mod.content);
      currentY = renderHtmlBlock(doc, contentHtml, margin, currentY, contentWidth, FONT, sizes, COLORS.textMed);
      currentY += 10;
    }
  }

  // Economic Detail Table
  if (currentY > pageHeight - 120) { doc.addPage(); currentY = 25; }
  doc.setFont(FONT, 'bold').setFontSize(sizes.h1).setTextColor(...COLORS.accent);
  doc.text(translateLabel(lang, 'ECONOMIC_DETAIL'), margin, currentY);
  doc.setDrawColor(...COLORS.accent);
  doc.setLineWidth(0.6);
  doc.line(margin, currentY + 2, margin + 25, currentY + 2);
  currentY += 10;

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

  if (quote.type === QuoteType.INTERNI) {
    for (const room of quote.rooms) {
      const translatedRoomName = await safeTranslate(room.name);
      tableBody.push([{ content: translatedRoomName, colSpan: colSpanCount, styles: { fillColor: [248, 250, 252], fontStyle: 'bold', textColor: COLORS.primary, cellPadding: 3 } }]);

      const extras = room.extras || [];
      const paintExtraIndex = extras.findIndex(e => (e.name || '').toString().toLowerCase().includes('tinteggiatur'));
      const hasPaintExtra = paintExtraIndex >= 0;

      if (hasPaintExtra) {
        const paintLabel = await safeTranslate('Tinteggiatura');
        const translatedPaintType = await safeTranslate(room.paintType || '');
        const translatedCeilingPaintType = room.ceilingPaintType ? await safeTranslate(room.ceilingPaintType) : translatedPaintType;

        if (room.priceMode === 'split') {
          if (room.areaWalls > 0) tableBody.push([
            paintLabel + ' ' + (await safeTranslate('Pareti')),
            ...(showDetailsColumn ? [translatedPaintType || room.paintType || '-'] : []),
            `€ ${room.paintCostPerSqm.toFixed(2)}`,
            localizeUnit('mq'),
            room.areaWalls.toFixed(1),
            `€ ${(room.areaWalls * room.paintCostPerSqm).toFixed(2)}`
          ]);
          if (room.areaCeiling > 0) tableBody.push([
            paintLabel + ' ' + (await safeTranslate('Soffitto')),
            ...(showDetailsColumn ? [translatedCeilingPaintType || (room.ceilingPaintType || room.paintType) || '-'] : []),
            `€ ${(room.ceilingPaintCost || room.paintCostPerSqm).toFixed(2)}`,
            localizeUnit('mq'),
            room.areaCeiling.toFixed(1),
            `€ ${(room.areaCeiling * (room.ceilingPaintCost || room.paintCostPerSqm)).toFixed(2)}`
          ]);
        } else if (room.totalArea > 0) {
          tableBody.push([
            paintLabel,
            ...(showDetailsColumn ? [translatedPaintType || room.paintType || '-'] : []),
            `€ ${room.paintCostPerSqm.toFixed(2)}`,
            localizeUnit('mq'),
            room.totalArea.toFixed(1),
            `€ ${(room.totalArea * room.paintCostPerSqm).toFixed(2)}`
          ]);
        }
      }

      for (let i = 0; i < room.extras.length; i++) {
        if (i === paintExtraIndex) continue;
        const e = room.extras[i];
        const translatedExtraName = await safeTranslate(e.name);
        let qtyLabel = (e.quantity || 1).toFixed(1);
        let uom = e.type === 'per_sqm' ? 'mq' : e.type === 'per_hour' ? 'h' : 'un';
        let amount = e.price * (e.quantity || 1);
        if (e.type === 'per_sqm') {
          let area = room.totalArea;
          if (e.appliedSurface === 'custom' && e.manualArea && e.manualArea > 0) area = e.manualArea;
          else if (e.appliedSurface === 'walls') area = room.areaWalls;
          else if (e.appliedSurface === 'ceiling') area = room.areaCeiling;
          qtyLabel = area.toFixed(1);
          amount = (e.price || 0) * area;
        }
        tableBody.push([translatedExtraName, ...(showDetailsColumn ? ['-'] : []), `€ ${e.price.toFixed(2)}`, localizeUnit(uom), qtyLabel, `€ ${amount.toFixed(2)}`]);
      }
    }
  } else {
    for (const item of (quote.workItems || [])) {
      const translatedWorkName = await safeTranslate(item.name);
      const translatedWorkTitle = await safeTranslate(item.title || '');
      const uom = item.billing === 'per_sqm' ? 'mq' : item.billing === 'per_hour' ? 'h' : 'un';
      const qty = (item.qty !== undefined && item.qty !== null) ? item.qty : 1;
      tableBody.push([translatedWorkName || 'Lavorazione', ...(showDetailsColumn ? [translatedWorkTitle || '-'] : []), `€ ${item.price.toFixed(2)}`, localizeUnit(uom), qty.toFixed(1), `€ ${(item.price * qty).toFixed(2)}`]);
    }
  }

  const columnStyles: any = showDetailsColumn 
    ? { 0: { cellWidth: 55 }, 1: { cellWidth: 40 }, 2: { halign: 'right' }, 3: { halign: 'center' }, 4: { halign: 'center' }, 5: { halign: 'right', fontStyle: 'bold' } }
    : { 0: { cellWidth: 95 }, 1: { halign: 'right' }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'right', fontStyle: 'bold' } };

  (doc as any).autoTable({
    startY: currentY,
    head: tableHead,
    body: tableBody,
    theme: 'plain',
    styles: { font: FONT, fontSize: 8.5, cellPadding: 2.5, textColor: COLORS.primary },
    headStyles: { fillColor: COLORS.primary, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    columnStyles: columnStyles,
    margin: { left: margin, right: margin }
  });

  currentY = (doc as any).lastAutoTable.finalY + 15;
  if (currentY > pageHeight - 150) { doc.addPage(); currentY = 25; }

  // Summary Box
  const subtotalValue = quote.totalCost + (quote.discount || 0);
  const discountValue = quote.discount || 0;
  const finalTotal = quote.totalCost;
  const totalsBoxHeight = 62;
  doc.setFillColor(...COLORS.accentLight);
  doc.roundedRect(margin, currentY, contentWidth, totalsBoxHeight, 4, 4, 'F');
  const padding = 8;
  const leftColX = margin + padding;
  const rightColX = margin + contentWidth * 0.62 + padding / 2;
  const rightColW = contentWidth * 0.38 - padding * 1.5;
  doc.setFont(FONT, 'normal').setFontSize(9).setTextColor(...COLORS.textMed);
  doc.text(translateLabel(lang, 'SUBTOTAL'), leftColX, currentY + 14);
  doc.setFont(FONT, 'bold').setFontSize(12).setTextColor(...COLORS.primary);
  doc.text(`€ ${subtotalValue.toFixed(2)}`, leftColX, currentY + 22);
  if (discountValue > 0) {
    doc.setFont(FONT, 'normal').setFontSize(9).setTextColor(185, 28, 28);
    doc.text(translateLabel(lang, 'DISCOUNT'), leftColX, currentY + 36);
    doc.setFont(FONT, 'bold').setFontSize(11).setTextColor(185, 28, 28);
    doc.text(`- € ${discountValue.toFixed(2)}`, leftColX, currentY + 44);
  }
  doc.setFillColor(...COLORS.accent);
  doc.roundedRect(rightColX, currentY + 10, rightColW, 36, 4, 4, 'F');
  doc.setFont(FONT, 'normal').setFontSize(8).setTextColor(255, 255, 255);
  doc.text(translateLabel(lang, 'NET_TOTAL'), rightColX + 8, currentY + 20);
  doc.setFont(FONT, 'bold').setFontSize(18).setTextColor(255, 255, 255);
  doc.text(`€ ${finalTotal.toFixed(2)}`, rightColX + rightColW - 8, currentY + 32, { align: 'right' });
  currentY += totalsBoxHeight + 14;

  // Global Quote Notes
  if (quote.notes) {
    if (currentY > pageHeight - 60) { doc.addPage(); currentY = 25; }
    const notesTitle = await safeTranslate('NOTE');
    doc.setFont(FONT, 'bold').setFontSize(sizes.h2).setTextColor(...COLORS.accent);
    doc.text(notesTitle, margin, currentY);
    doc.setDrawColor(...COLORS.accent); doc.setLineWidth(0.4); doc.line(margin, currentY + 2, margin + 20, currentY + 2);
    currentY += 12;
    const translatedNotes = await safeTranslate(quote.notes);
    const notesHtml = `<div style="font-size: 11pt; color: rgb(${COLORS.primary.join(',')});">${translatedNotes.replace(/\n/g, '<br/>')}</div>`;
    currentY = renderHtmlBlock(doc, notesHtml, margin, currentY, contentWidth, FONT, { ...sizes, body: 11 }, COLORS.primary);
    currentY += 15;
  }

  if (currentY > pageHeight - 80) { doc.addPage(); currentY = 25; }

  // Terms and Conditions
  doc.setFont(FONT, 'bold').setFontSize(sizes.h2).setTextColor(...COLORS.accent);
  doc.text(translateLabel(lang, 'TERMS'), margin, currentY);
  doc.setDrawColor(...COLORS.accent); doc.setLineWidth(0.4); doc.line(margin, currentY + 2, margin + 20, currentY + 2);
  currentY += 12;
  const translatedDisclaimer = await safeTranslate(settings.disclaimer);
  const translatedFootnote = await safeTranslate(settings.footnote);
  const termsHtml = `<div style="font-size: 10.5pt; color: rgb(${COLORS.textMed.join(',')});">${translatedDisclaimer ? `<p>${translatedDisclaimer}</p>` : ''}${translatedFootnote ? `<p>${translatedFootnote.replace(/\n/g, '<br/>')}</p>` : ''}</div>`;
  currentY = renderHtmlBlock(doc, termsHtml, margin, currentY, contentWidth, FONT, { ...sizes, body: 10.5 }, COLORS.textMed);

  // SECTION: ALLEGATI (Images)
  if (includeImages) {
    // 1. Room-specific photos (Interni)
    if (quote.type === QuoteType.INTERNI) {
      for (const room of quote.rooms) {
        if (room.referencePhotos && room.referencePhotos.length > 0) {
          doc.addPage();
          currentY = 25;
          const roomTitle = await safeTranslate(`ALLEGATI: ${room.name}`);
          doc.setFont(FONT, 'bold').setFontSize(sizes.h1).setTextColor(...COLORS.accent);
          doc.text(roomTitle, margin, currentY);
          doc.setDrawColor(...COLORS.accent); doc.setLineWidth(0.6); doc.line(margin, currentY + 2, margin + 50, currentY + 2);
          currentY += 15;

          for (const photo of room.referencePhotos) {
            const img = await loadImage(photo.dataUrl);
            if (img) {
              const maxWidth = contentWidth;
              const maxHeight = 100;
              const ratio = img.height / img.width;
              let imgW = maxWidth;
              let imgH = imgW * ratio;
              if (imgH > maxHeight) { imgH = maxHeight; imgW = imgH / ratio; }

              if (currentY + imgH + 10 > pageHeight - 30) { doc.addPage(); currentY = 25; }
              doc.addImage(photo.dataUrl, 'JPEG', margin + (contentWidth - imgW)/2, currentY, imgW, imgH);
              currentY += imgH + 15;
            }
          }
        }
      }
    }

    // 2. Global Rendering photos (Esterni/Generica)
    if (quote.renderingPhotos && quote.renderingPhotos.length > 0) {
      doc.addPage();
      currentY = 25;
      const renderingTitle = await safeTranslate('ALLEGATI');
      doc.setFont(FONT, 'bold').setFontSize(sizes.h1).setTextColor(...COLORS.accent);
      doc.text(renderingTitle, margin, currentY);
      doc.setDrawColor(...COLORS.accent); doc.setLineWidth(0.6); doc.line(margin, currentY + 2, margin + 40, currentY + 2);
      currentY += 15;

      for (const photo of quote.renderingPhotos) {
        const img = await loadImage(photo.dataUrl);
        if (img) {
          const maxWidth = contentWidth;
          const maxHeight = 100;
          const ratio = img.height / img.width;
          let imgW = maxWidth;
          let imgH = imgW * ratio;
          if (imgH > maxHeight) { imgH = maxHeight; imgW = imgH / ratio; }

          if (currentY + imgH + 20 > pageHeight - 30) { doc.addPage(); currentY = 25; }
          doc.addImage(photo.dataUrl, 'JPEG', margin + (contentWidth - imgW)/2, currentY, imgW, imgH);
          currentY += imgH + 5;

          if (photo.description) {
            const translatedDesc = await safeTranslate(photo.description);
            doc.setFont(FONT, 'normal').setFontSize(sizes.body).setTextColor(...COLORS.textMed);
            const lines = doc.splitTextToSize(translatedDesc, contentWidth - 10);
            doc.text(lines, margin + 5, currentY);
            currentY += (lines.length * (sizes.body * 0.5)) + 15;
          } else {
            currentY += 10;
          }
        }
      }
    }
  }

  // Footer Banner
  if (!hideFooterBanner) {
    const totalPages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      const footerY = pageHeight - 42;
      doc.setFillColor(...COLORS.accentLight); doc.rect(0, footerY, pageWidth, 42, 'F');
      doc.setDrawColor(...COLORS.accent); doc.setLineWidth(0.5); doc.line(0, footerY, pageWidth, footerY);
      if (qrDataUrl) doc.addImage(qrDataUrl, 'PNG', margin, footerY + 6, 22, 22);
      doc.setFont(FONT, 'bold').setFontSize(10).setTextColor(...COLORS.primary);
      doc.text(settings.name || '', qrDataUrl ? margin + 30 : margin, footerY + 11);
      doc.setFont(FONT, 'normal').setFontSize(8.5).setTextColor(...COLORS.textMed);
      if (settings.website) doc.text(`Portfolio: ${settings.website.replace('https://', '')}`, qrDataUrl ? margin + 30 : margin, footerY + 17);
      doc.text(`${settings.email || ''}  |  Tel: ${settings.phone || ''}`, qrDataUrl ? margin + 30 : margin, footerY + 23);
      doc.setFontSize(sizes.footer).setTextColor(...COLORS.textMed);
      doc.text(translateLabel(lang, 'PAGE_OF', { page: String(i), total: String(totalPages) }), pageWidth - margin, pageHeight - 6, { align: 'right' });
    }
  }

  return doc;
};