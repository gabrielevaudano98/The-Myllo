import React, { memo, useEffect, useRef, useState } from 'react';
import { GripVertical, Plus, ZoomIn, ZoomOut } from 'lucide-react';
import { Button, InlineStatus, Skeleton } from '../../components/ui';
import type { ClientInfo, CompanySettings, Quote, QuoteModuleInstance } from '../../types';
import { placeOf, type ModulePlace } from '../domain/modules';
import { useDocumentPreview } from '../hooks/useDocumentPreview';
import type { PageBlock } from '../domain/pageBlocks';
import { PdfPagePreview } from './PdfPagePreview';
import '../styles/pdf-style.css';

/** Parts of the page that are changed somewhere else in the quote. */
export type DocumentPart = 'job' | 'works' | 'totals' | 'notes';
const PART_NAMES: Record<DocumentPart, string> = { job: 'Dati del lavoro', works: 'Lavori', totals: 'Prezzi e IVA', notes: 'Note per il cliente' };

const HEIGHT = 297;
const percent = (y: number) => `${(y / HEIGHT) * 100}%`;
const Page = memo(PdfPagePreview);

interface Spot { page: number; y: number; place: ModulePlace; before: string | null }

interface Props {
  quote: Quote;
  client: ClientInfo;
  settings: CompanySettings;
  /** The texts on the page, with the one being written. */
  items: QuoteModuleInstance[];
  /** The text being written. */
  editing: string | null;
  onEdit: (id: string) => void;
  onMove: (id: string, place: ModulePlace, before: string | null) => void;
  onAdd: (place: ModulePlace) => void;
  onPart: (part: DocumentPart) => void;
}

/**
 * The real pages of the PDF, drawn by the generator itself: each text is where the customer reads it. A text is
 * opened with a click, dragged by its handle, or added with «+» before the costs and at the end.
 * For the mouse and the finger only: the list beside it does the same things for keyboard and screen readers.
 */
export function DocumentPaper({ quote, client, settings, items, editing, onEdit, onMove, onAdd, onPart }: Props) {
  const { preview, failed, retry } = useDocumentPreview(quote, client, settings);
  const [large, setLarge] = useState(false);
  const desk = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; spot: Spot | null } | null>(null);
  const busy = editing !== null;

  // The text being written comes into view, without moving the rest of the screen.
  const target = preview?.blocks.find(block => block.id === `text:${editing}`);
  const targetKey = target && `${target.id}:${target.page}`;
  useEffect(() => {
    const box = desk.current;
    const node = box?.querySelector<HTMLElement>('[data-current]');
    if (!box || !node) return;
    const a = box.getBoundingClientRect(), b = node.getBoundingClientRect();
    box.scrollBy({ top: b.top - a.top - 48, left: b.left - a.left - (a.width - b.width) / 2 });
  }, [targetKey]);

  useEffect(() => {
    if (!drag) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setDrag(null); } };
    document.addEventListener('keydown', cancel);
    return () => document.removeEventListener('keydown', cancel);
  }, [drag !== null]);

  if (!preview) return <div className="doc-paper">
    {failed ? <InlineStatus tone="info" action={<Button variant="outline" onClick={retry}>Riprova</Button>}>Non riesco a mostrare il foglio. Puoi scrivere i testi lo stesso.</InlineStatus>
      : <div className="doc-paper__loading" role="status"><span className="sr-only">Preparo il foglio…</span><Skeleton /></div>}
  </div>;

  const spots: Spot[] = (['start', 'end'] as const).flatMap(place => [
    ...items.filter(item => placeOf(item) === place).flatMap(item => {
      const block = preview.blocks.find(entry => entry.id === `text:${item.id}`);
      return block ? [{ page: block.page, y: block.top - 1, place, before: item.id }] : [];
    }),
    { ...preview.places[place], y: preview.places[place].y - 3, place, before: null },
  ]);
  const nearest = (x: number, y: number): Spot | null => {
    let best: Spot | null = null;
    let distance = Infinity;
    for (const spot of spots) {
      const box = desk.current?.querySelector(`[data-page="${spot.page}"]`)?.getBoundingClientRect();
      if (!box) continue;
      const away = Math.abs(box.top + (spot.y / HEIGHT) * box.height - y) + Math.max(0, box.left - x, x - box.right);
      if (away < distance) { best = spot; distance = away; }
    }
    return best;
  };

  const grip = (id: string) => ({
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ id, spot: null });
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (drag?.id !== id) return;
      const box = desk.current!.getBoundingClientRect();
      if (event.clientY < box.top + 40) desk.current!.scrollBy({ top: -14 });
      else if (event.clientY > box.bottom - 40) desk.current!.scrollBy({ top: 14 });
      setDrag({ id, spot: nearest(event.clientX, event.clientY) });
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      // Where it is let go, not where it was drawn last: a quick drag ends before the next frame.
      const spot = drag?.id === id && drag.spot ? nearest(event.clientX, event.clientY) : null;
      setDrag(null);
      if (spot) onMove(id, spot.place, spot.before);
    },
    onPointerCancel: () => setDrag(null),
  });

  const area = (block: PageBlock) => {
    const style = { insetBlockStart: percent(block.top), blockSize: percent(block.bottom - block.top) };
    const key = `${block.id}:${block.page}`;
    const id = block.id.startsWith('text:') ? block.id.slice(5) : null;
    if (!id) {
      const part = block.id as DocumentPart;
      return <button key={key} type="button" tabIndex={-1} className="doc-block" style={style} disabled={busy} title={`Cambia: ${PART_NAMES[part]}`} onClick={() => onPart(part)}>
        <span className="doc-block__name">{PART_NAMES[part]}</span>
      </button>;
    }
    const current = editing === id;
    return <div key={key} className="doc-block doc-block--text" style={style} data-text={id} data-current={current || undefined} data-moving={drag?.id === id || undefined}>
      <button type="button" tabIndex={-1} className="doc-block__open" disabled={busy} title="Modifica questo testo" onClick={() => onEdit(id)}>
        <span className="doc-block__name">{current ? 'Stai scrivendo qui' : 'Modifica'}</span>
      </button>
      {!busy && block === preview.blocks.find(entry => entry.id === block.id) && <button type="button" tabIndex={-1} className="doc-block__grip" title="Trascina per spostare" {...grip(id)}><span><GripVertical size={16} /></span></button>}
    </div>;
  };

  return <div className="doc-paper" data-large={large || undefined} data-dragging={drag ? '' : undefined}>
    <div className="doc-paper__bar">
      <p>{preview.pages.length === 1 ? 'Il PDF, 1 pagina' : `Il PDF, ${preview.pages.length} pagine`}</p>
      <Button variant="ghost" aria-pressed={large} iconStart={large ? <ZoomOut size={18} aria-hidden /> : <ZoomIn size={18} aria-hidden />} onClick={() => setLarge(value => !value)}>{large ? 'Riduci' : 'Ingrandisci'}</Button>
    </div>
    {/* The mouse never takes the focus in here: the page is hidden from screen readers. */}
    <div ref={desk} className="doc-paper__desk" aria-hidden="true" onMouseDown={event => event.preventDefault()}>
      {preview.pages.map((shapes, index) => <div key={index} className="doc-page" data-page={index + 1}>
        <Page shapes={shapes} label={`Pagina ${index + 1}`} />
        {preview.blocks.filter(block => block.page === index + 1).map(area)}
        {!busy && !drag && (['start', 'end'] as const).filter(place => preview.places[place].page === index + 1).map(place =>
          <button key={place} type="button" tabIndex={-1} className="doc-add" style={{ insetBlockStart: percent(preview.places[place].y - 3) }}
            title={place === 'start' ? 'Aggiungi un testo prima dei costi' : 'Aggiungi un testo alla fine'} onClick={() => onAdd(place)}><span><Plus size={14} strokeWidth={2.5} />Testo</span></button>)}
        {drag?.spot?.page === index + 1 && <div className="doc-drop" style={{ insetBlockStart: percent(drag.spot.y) }}><span>{drag.spot.place === 'start' ? 'Prima dei costi' : 'Alla fine'}</span></div>}
      </div>)}
    </div>
    {failed && <InlineStatus tone="info" action={<Button variant="outline" onClick={retry}>Riprova</Button>}>Il foglio non è aggiornato.</InlineStatus>}
  </div>;
}
