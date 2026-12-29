// Formatted texts of a quote (clauses, final notes, room notes) as the HTML the shared editor writes.
// Pure strings: the PDF, the translation and the tests read them without a DOM.
//
// Notes keep their plain text where it has always been (`notes`, `clientNotes`, `internalNotes`): PDF tables, customer
// page and search read that. The formatting sits beside it (`…Html`) and counts only while it says the same words.

/** Images live inside the text, so they are small: a sent version has a size limit (revisionSnapshot.ts). */
export const TEXT_IMAGE_MAX_BYTES = 45 * 1024;
export const TEXT_IMAGE_MAX_SIDE = 1000;
/** Images allowed in all the texts of one quote, and in all the reusable texts of the company. */
export const TEXT_IMAGES_MAX = 5;
export const TEMPLATE_IMAGES_MAX = 15;
export const SAFE_TEXT_IMAGE = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export type ImageSize = 'small' | 'medium' | 'large';
export const IMAGE_SIZES: Record<ImageSize, { label: string; share: number }> = {
  small: { label: 'Piccola', share: .35 }, medium: { label: 'Media', share: .6 }, large: { label: 'Grande', share: 1 },
};
export const imageSize = (value: unknown): ImageSize => value === 'small' || value === 'large' ? value : 'medium';

const IMAGE = /<img\b[^>]*>/gi;
export const countImages = (...texts: (string | undefined)[]): number => texts.reduce((sum, html) => sum + (html?.match(IMAGE)?.length ?? 0), 0);
/** What there is to read: an image never reaches a translation or a search for names. */
export const withoutImages = (html: string): string => html.replace(IMAGE, '');

/** Applies `change` to the words only; the images stay where they are. */
export async function mapWords(html: string, change: (part: string) => Promise<string>): Promise<string> {
  if (!/<img\b/i.test(html)) return change(html);
  const parts = html.split(/(<img\b[^>]*>)/i);
  return (await Promise.all(parts.map(part => /^<img\b/i.test(part) || !part.trim() ? part : change(part)))).join('');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = (text: string) => text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
  if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
  const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
});
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The same words without formatting: one line per paragraph, «• » and «1. » in front of the items. */
export function htmlToText(html: string | undefined): string {
  if (!html) return '';
  const lines: string[] = [];
  const lists: { ordered: boolean; count: number }[] = [];
  let line: string | null = null;
  let item = '';
  const close = () => { if (line !== null) lines.push(item + line); line = null; item = ''; };
  for (const token of html.match(/<[^>]*>|[^<]+/g) ?? []) {
    if (token[0] !== '<') {
      const text = decodeEntities(token);
      if (line !== null || text.trim()) line = (line ?? '') + text;
      continue;
    }
    const [, end, name] = /^<(\/?)([a-z\d]*)/i.exec(token)!;
    const tag = name.toLowerCase();
    if (tag === 'br') { if (line !== null) line += '\n'; }
    else if (tag === 'ul' || tag === 'ol') { close(); if (end) lists.pop(); else lists.push({ ordered: tag === 'ol', count: 0 }); }
    else if (tag === 'li') {
      close();
      if (!end) {
        const list = lists[lists.length - 1];
        if (list) list.count++;
        item = list?.ordered ? `${list.count}. ` : '• ';
        line = '';
      }
    } else if (/^(p|div|h[1-6]|blockquote)$/.test(tag)) {
      // The paragraph of an item is the item itself.
      if (lists.length) continue;
      if (end) { line ??= ''; close(); } else { close(); line = ''; }
    }
  }
  close();
  return lines.map(text => text.replace(/\n$/, '').replace(/[ \t]+$/gm, '')).join('\n').trim();
}

/** Text written before the formatting existed, or changed without it. */
export function textToHtml(text: string | undefined): string {
  if (!text?.trim()) return '';
  let html = '';
  let list = '';
  for (const line of text.trim().split(/\r?\n/)) {
    const bullet = /^\s*•\s+(.*)$/.exec(line);
    const number = /^\s*\d{1,3}\.\s+(.*)$/.exec(line);
    const next = bullet ? 'ul' : number ? 'ol' : '';
    if (next !== list) html += (list ? `</${list}>` : '') + (next ? `<${next}>` : '');
    list = next;
    const words = escape((bullet ?? number)?.[1] ?? line).trimEnd();
    html += next ? `<li>${words}</li>` : words ? `<p>${words}</p>` : '<p><br></p>';
  }
  return html + (list ? `</${list}>` : '');
}

/** What the editor opens and the PDF prints: the formatting when it belongs to `text`, otherwise the text alone. */
export const richNote = (text: string | undefined, html: string | undefined): string =>
  html && htmlToText(html) === (text ?? '').trim() ? html : textToHtml(text);

/** What to save for a note: the words, and the formatting only when there is some. */
export function noteFields(html: string): { text: string; html: string | undefined } {
  const text = htmlToText(html);
  const kept = (text || countImages(html)) && html !== textToHtml(text) ? html : undefined;
  return { text, html: kept };
}
