/**
 * PDF helper utilities for pdfService.ts
 * - Enhanced renderHtmlBlock to respect block elements and explicit line breaks
 * - Improved list rendering with proper indentation and bullet handling
 * - Added basic page break detection inside rendering loops
 */

export const loadImage = (src: string): Promise<HTMLImageElement | null> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn(`[pdf] Failed to load image: ${src}`);
      resolve(null);
    };
    img.src = src;
  });
};

export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1] || '';
      resolve(base64);
    };
    reader.readAsDataURL(blob);
  });
};

export const addFontFromUrl = async (doc: any, url: string, vfsName: string, fontFamily: string, style: 'normal' | 'bold') => {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return;
    const blob = await resp.blob();
    const base64 = await blobToBase64(blob);
    if (typeof doc.addFileToVFS === 'function' && typeof doc.addFont === 'function') {
      doc.addFileToVFS(vfsName, base64);
      doc.addFont(vfsName, fontFamily, style);
    }
  } catch (e) {
    console.warn('[pdf] addFontFromUrl failed', url, e);
  }
};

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
  textColor: number[]
) => {
  const lineHeight = fontSize * 0.48;
  const paragraphSpacing = 1.2;
  let currentY = checkPageBreak(doc, y, lineHeight);
  
  const indentSize = prefix ? 6 : 0;
  const contentStartX = x + indentSize;
  let cursorX = contentStartX;

  const drawWord = (word: string, style: any, targetX: number, targetY: number) => {
    const fontStyle = style && style.fontStyle ? style.fontStyle : 'normal';
    try { doc.setFont(FONT as any, fontStyle); } catch { doc.setFont('helvetica' as any, fontStyle); }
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
    const w = doc.getTextWidth(item.word);
    
    if (cursorX + w > x + maxWidth && cursorX > contentStartX) {
      currentY += lineHeight + paragraphSpacing;
      currentY = checkPageBreak(doc, currentY, lineHeight);
      cursorX = contentStartX;
    }
    
    if (cursorX === contentStartX && item.word.trim().length === 0) continue;

    const widthUsed = drawWord(item.word, item.style, cursorX, currentY);
    cursorX += widthUsed;
  }

  return currentY + lineHeight + paragraphSpacing;
};

export const renderHtmlBlock = (doc: any, html: string, x: number, y: number, maxWidth: number, FONT: string, sizes: any, textColor: number[]) => {
  let parser;
  try {
    parser = new DOMParser();
  } catch (e) {
    const plain = html.replace(/<\/?[^>]+(>|$)/g, "");
    doc.setFont(FONT as any, 'normal').setFontSize(sizes.body).setTextColor(...textColor);
    const lines = doc.splitTextToSize(plain, maxWidth);
    doc.text(lines, x, y);
    return y + lines.length * (sizes.body * 0.5);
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
          currentY = checkPageBreak(doc, currentY, size * 0.6);
          try { doc.setFont(FONT as any, 'bold'); } catch { doc.setFont('helvetica' as any, 'bold'); }
          doc.setFontSize(size).setTextColor(...textColor);
          const lines = doc.splitTextToSize(el.textContent?.trim() || '', maxWidth);
          doc.text(lines, x, currentY);
          currentY += (lines.length * (size * 0.45)) + 4;
        } 
        else if (tag === 'ul' || tag === 'ol') {
          const listItems = Array.from(el.querySelectorAll('li'));
          listItems.forEach((li, idx) => {
            const prefix = tag === 'ol' ? `${idx + 1}.` : '•';
            const tokens = processNode(li);
            currentY = renderParagraphTextWithInline(doc, prefix, tokens, x, currentY, maxWidth, FONT, sizes.body, textColor);
          });
          currentY += 2;
        } 
        else if (tag === 'li') {
          const tokens = processNode(el);
          currentY = renderParagraphTextWithInline(doc, '•', tokens, x, currentY, maxWidth, FONT, sizes.body, textColor);
        }
        else if (tag === 'br') {
          currentY += (sizes.body * 0.5) + 2;
          currentY = checkPageBreak(doc, currentY, 2);
        } 
        else if (['p', 'div', 'section', 'article'].includes(tag)) {
          const tokens = processNode(el);
          if (tokens.length > 0 && tokens.some(t => t.text.trim().length > 0)) {
            currentY = renderParagraphTextWithInline(doc, '', tokens, x, currentY, maxWidth, FONT, sizes.body, textColor);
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
        currentY = renderParagraphTextWithInline(doc, '', [{ text: node.textContent, style: {} }], x, currentY, maxWidth, FONT, sizes.body, textColor);
      }
    });
  };

  walk(container.childNodes);
  return currentY;
};