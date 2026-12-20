import { logger } from './logger';
export const loadImage = (src: string): Promise<HTMLImageElement | null> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      logger.warn('pdf.attachment_image_failed');
      resolve(null);
    };
    img.src = src;
  });
};

export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1] || '';
      if (base64) resolve(base64);
      else reject(reader.error || new Error('Empty PDF font file'));
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read the PDF font'));
    reader.readAsDataURL(blob);
  });
};

const fontCache = new Map<string, Promise<string>>();

export function fetchPdfFont(url: string) {
  let asset = fontCache.get(url);
  if (!asset) {
    asset = fetch(url).then(async response => {
      if (!response.ok) throw new Error(`Font asset returned ${response.status}`);
      return blobToBase64(await response.blob());
    });
    fontCache.set(url, asset);
    void asset.catch(() => fontCache.delete(url));
  }
  return asset;
}

export async function addFontFromUrl(doc: any, url: string, vfsName: string, fontFamily: string, style: 'normal' | 'bold') {
  doc.addFileToVFS(vfsName, await fetchPdfFont(url));
  doc.addFont(vfsName, fontFamily, style);
}

/**
 * Check and handle page break
 */
const checkPageBreak = (doc: any, currentY: number, needed: number, margin = 15): number => {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + needed > pageHeight - margin) {
    doc.addPage();
    return 25; // Header space on new page
  }
  return currentY;
};

/**
 * Renders a block of text with inline styles support (bold/italic)
 * and handles "hanging indent" for list items.
 */
export const renderParagraphTextWithInline = (
  doc: any, 
  prefix: string, 
  tokens: any[], 
  x: number, 
  y: number, 
  maxWidth: number, 
  FONT: string, 
  fontSize: number, 
  textColor: number[],
  bottomMargin = 15
) => {
  const lineHeight = fontSize * 0.48;
  const paragraphSpacing = 1.2;
  let currentY = checkPageBreak(doc, y, lineHeight, bottomMargin);
  
  const indentSize = prefix ? 6 : 0;
  const contentStartX = x + indentSize;
  let cursorX = contentStartX;

  const drawWord = (word: string, style: any, targetX: number, targetY: number) => {
    const fontStyle = style && style.fontStyle ? style.fontStyle : 'normal';
    try { doc.setFont(style.fontFamily || FONT, fontStyle); } catch { doc.setFont('helvetica' as any, fontStyle); }
    doc.setFontSize(fontSize);
    doc.setTextColor(...textColor);
    doc.text(String(word), targetX, targetY);
    
    const w = doc.getTextWidth(String(word));
    if (style && style.underline) {
      const underlineY = targetY + 0.8;
      doc.setDrawColor(...textColor);
      doc.setLineWidth(0.2);
      doc.line(targetX, underlineY, targetX + w, underlineY);
    }
    return w;
  };

  // 1. Draw Prefix (bullet or number)
  if (prefix) {
    try { doc.setFont(FONT as any, 'bold'); } catch { doc.setFont('helvetica' as any, 'bold'); }
    doc.setFontSize(fontSize);
    doc.setTextColor(...textColor);
    doc.text(prefix, x, currentY);
  }

  // 2. Process words
  const wordsWithStyle: { word: string; style: any }[] = [];
  tokens.forEach((t: any) => {
    const plain = (t.text || '');
    const parts = plain.split(/(\s+)/).filter((p: string) => p.length > 0);
    parts.forEach((w: string) => wordsWithStyle.push({ word: w, style: t.style || {} }));
  });

  // 3. Line wrapping with indentation
  for (const item of wordsWithStyle) {
    const fontStyle = item.style.fontStyle || 'normal';
    const useInstalledStyle = doc.getFontList()[FONT]?.includes(fontStyle);
    const needsUnicode = /[^\u0000-\u00ff]/.test(item.word);
    const family = useInstalledStyle || needsUnicode ? FONT : 'helvetica';
    const resolvedStyle = !useInstalledStyle && needsUnicode
      ? (fontStyle === 'bolditalic' ? 'bold' : 'normal')
      : fontStyle;
    doc.setFont(family, resolvedStyle).setFontSize(fontSize);
    if (item.word === '\n') {
      currentY = checkPageBreak(doc, currentY + lineHeight, lineHeight, bottomMargin);
      cursorX = contentStartX;
      continue;
    }
    const availableWidth = maxWidth - indentSize;
    const fragments: string[] = doc.getTextWidth(item.word) > availableWidth
      ? doc.splitTextToSize(item.word, availableWidth)
      : [item.word];
    for (const fragment of fragments) {
      doc.setFont(family, resolvedStyle).setFontSize(fontSize);
      if (cursorX + doc.getTextWidth(fragment) > x + maxWidth && cursorX > contentStartX) {
        currentY = checkPageBreak(doc, currentY + lineHeight, lineHeight, bottomMargin);
        cursorX = contentStartX;
      }
      if (!fragment.trim() && cursorX === contentStartX) continue;
      cursorX += drawWord(fragment, { ...item.style, fontStyle: resolvedStyle, fontFamily: family }, cursorX, currentY);
    }
  }

  return currentY + lineHeight + paragraphSpacing;
};

export const renderHtmlBlock = (doc: any, html: string, x: number, y: number, maxWidth: number, FONT: string, sizes: any, textColor: number[], bottomMargin = 15) => {
  let parser;
  try {
    parser = new DOMParser();
  } catch (e) {
    const plain = html.replace(/<br\s*\/?\s*>|<\/(?:p|div|li|h[1-4])>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
    doc.setFont(FONT, 'normal').setFontSize(sizes.body).setTextColor(...textColor);
    const lineHeight = sizes.body * 0.45;
    for (const line of doc.splitTextToSize(plain, maxWidth)) {
      y = checkPageBreak(doc, y, lineHeight, bottomMargin);
      doc.text(line, x, y);
      y += lineHeight;
    }
    return y;
  }

  // Normalize list structure
  const normalizedHtml = html
    .replace(/<p><br><\/p>/g, '<br/>')
    .replace(/<div><br><\/div>/g, '<br/>')
    .replace(/<div[^>]*>/g, '<p>')
    .replace(/<\/div>/g, '</p>');

  const container = parser.parseFromString(`<div>${normalizedHtml}</div>`, 'text/html').body.firstElementChild;
  if (!container) return y;

  let currentY = y;

  const processNode = (node: Node, parentStyle = {}): any[] => {
    if (node.nodeType === 3) {
      return [{ text: node.textContent || '', style: parentStyle }];
    }
    if (node.nodeType !== 1) return [];

    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const style: any = { ...parentStyle };
    if (tag === 'br') return [{ text: '\n', style }];
    
    if (['b', 'strong'].includes(tag)) style.fontStyle = 'bold';
    if (['i', 'em'].includes(tag)) style.fontStyle = style.fontStyle === 'bold' ? 'bolditalic' : 'italic';
    if (tag === 'u') style.underline = true;

    const result: any[] = [];
    node.childNodes.forEach(child => {
      result.push(...processNode(child, style));
    });
    return result;
  };

  const walk = (nodes: NodeList) => {
    Array.from(nodes).forEach(node => {
      if (node.nodeType === 1) {
        const el = node as Element;
        const tag = el.tagName.toLowerCase();

        if (['h1', 'h2', 'h3', 'h4'].includes(tag)) {
          const size = tag === 'h1' ? sizes.title : tag === 'h2' ? sizes.h1 : sizes.h2;
          try { doc.setFont(FONT as any, 'bold'); } catch { doc.setFont('helvetica' as any, 'bold'); }
          doc.setFontSize(size).setTextColor(...textColor);
          const lines = doc.splitTextToSize(el.textContent?.trim() || '', maxWidth);
          for (const line of lines) {
            currentY = checkPageBreak(doc, currentY, size * 0.45, bottomMargin);
            doc.text(line, x, currentY);
            currentY += size * 0.45;
          }
          currentY += 4;
        } 
        else if (tag === 'ul' || tag === 'ol') {
          const listItems = Array.from(el.querySelectorAll('li'));
          listItems.forEach((li, idx) => {
            const prefix = tag === 'ol' ? `${idx + 1}.` : '•';
            const tokens = processNode(li);
            currentY = renderParagraphTextWithInline(doc, prefix, tokens, x, currentY, maxWidth, FONT, sizes.body, textColor, bottomMargin);
          });
          currentY += 2;
        } 
        else if (tag === 'li') {
          const tokens = processNode(el);
          currentY = renderParagraphTextWithInline(doc, '•', tokens, x, currentY, maxWidth, FONT, sizes.body, textColor, bottomMargin);
        }
        else if (tag === 'br') {
          currentY += (sizes.body * 0.5) + 2;
          currentY = checkPageBreak(doc, currentY, 2, bottomMargin);
        } 
        else if (['p', 'div', 'section', 'article'].includes(tag)) {
          const tokens = processNode(el);
          if (tokens.length > 0 && tokens.some(t => t.text.trim().length > 0)) {
            currentY = renderParagraphTextWithInline(doc, '', tokens, x, currentY, maxWidth, FONT, sizes.body, textColor, bottomMargin);
            currentY += 1;
          } else {
            // Handle empty paragraphs as line breaks
            currentY += 2;
          }
        } 
        else {
          walk(node.childNodes);
        }
      } else if (node.nodeType === 3 && node.textContent?.trim()) {
        currentY = renderParagraphTextWithInline(doc, '', [{ text: node.textContent, style: {} }], x, currentY, maxWidth, FONT, sizes.body, textColor, bottomMargin);
      }
    });
  };

  walk(container.childNodes);
  return currentY;
};