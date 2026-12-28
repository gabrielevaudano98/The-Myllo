import type { NoteMark, NoteRun } from '../../types.ts';
import { cleanRuns, NOTE_MAX, type NoteLine } from './clientNotes.ts';
import { decodeEntities } from './richText.ts';

const MARKS: Record<string, NoteMark> = { b: 'bold', strong: 'bold', i: 'italic', em: 'italic', u: 'underline', s: 'strike', strike: 'strike', del: 'strike', mark: 'highlight' };

/** A text of the shared editor as lines of the notes page: one row per paragraph, title or item. Pure: no DOM. */
export function noteLinesFromHtml(html: string): NoteLine[] {
  const lines: NoteLine[] = [];
  const marks: NoteMark[] = [];
  const links: string[] = [];
  let list: 'bullet' | 'number' = 'bullet';
  let item = false;
  let kind: NoteLine['kind'] = 'text';
  let runs: NoteRun[] = [];
  const close = () => {
    // A paragraph longer than a row goes on in the next one: no word is lost.
    let part: NoteRun[] = [];
    let room = NOTE_MAX;
    const flush = () => {
      const text = part.map(run => run.text).join('');
      if (text.trim()) { const formatted = cleanRuns(part, text); lines.push({ kind, text, ...(formatted ? { runs: formatted } : {}) }); }
      part = []; room = NOTE_MAX;
    };
    for (const run of runs) {
      let rest = run.text;
      while (rest.length > room) { part.push({ ...run, text: rest.slice(0, room) }); rest = rest.slice(room); flush(); }
      if (rest) { part.push({ ...run, text: rest }); room -= rest.length; }
    }
    flush();
    runs = [];
  };
  for (const token of html.match(/<[^>]*>|[^<]+/g) ?? []) {
    if (token[0] !== '<') {
      const link = links[links.length - 1];
      runs.push({ text: decodeEntities(token), ...(marks.length ? { marks: [...new Set(marks)] } : {}), ...(link ? { link } : {}) });
      continue;
    }
    const [, end, name] = /^<(\/?)([a-z\d]*)/i.exec(token)!;
    const tag = name.toLowerCase();
    if (MARKS[tag]) { if (end) marks.splice(marks.lastIndexOf(MARKS[tag]), 1); else marks.push(MARKS[tag]); }
    else if (tag === 'a') { if (end) links.pop(); else links.push(decodeEntities(/\bhref="([^"]*)"/i.exec(token)?.[1] ?? '')); }
    else if (tag === 'br') close();
    else if (tag === 'ul' || tag === 'ol') { close(); list = tag === 'ol' ? 'number' : 'bullet'; item = false; kind = 'text'; }
    else if (/^(?:p|div|li|h[1-6])$/.test(tag)) {
      close();
      if (tag === 'li') item = !end;
      // The editor puts a paragraph inside each item of a list.
      kind = item ? list : end ? 'text' : tag[0] === 'h' ? (Number(tag[1]) > 3 ? 'subheading' : 'heading') : 'text';
    }
  }
  close();
  return lines;
}
