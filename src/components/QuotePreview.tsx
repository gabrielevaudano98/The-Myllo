import React from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import type { CalculatedRoom, Quote } from '../../types';
import { money } from '../domain/quote';
import { formatQuantity } from '../domain/format';
import { roomRows } from '../domain/roomLines';
import { hasPendingClientNote, publicRoomNote } from '../domain/roomNotes';
import { RenderingPhotosSection } from './RenderingPhotosSection';
import type { PhotoCommand } from '../domain/photoCommands';
import { Button, Menu } from '../../components/ui';
import '../styles/measure.css';

interface QuotePreviewProps {
  quote: Quote;
  roomActionsDisabled?: boolean;
  onAddRoom: () => void;
  onEditRoom: (room: CalculatedRoom) => void;
  onRemoveRoom: (id: string) => void;
  onDuplicateRoom?: (id: string) => void;
  onPhotoCommand: (command: PhotoCommand, removed: ReadonlySet<string>) => void;
  /** Undo and redo, beside the title. */
  tools?: React.ReactNode;
  // Amounts, discount and step actions live in the editor's summary; accepted and unused here.
  embedded?: boolean;
  onChange?: (patch: Partial<Quote>) => void;
  onNext?: () => void;
  discountText?: string;
  discountError?: string | null;
  onDiscountChange?: (text: string) => void;
}

/** What a row says under the name: surface, works and which notes the room carries. */
const roomMeta = (room: CalculatedRoom) => {
  const works = room.extras?.length ?? 0;
  return [
    formatQuantity(room.totalArea, 'm²'),
    works === 1 ? '1 lavorazione' : `${works} lavorazioni`,
    publicRoomNote(room) && 'note per il cliente',
    hasPendingClientNote(room) && 'note da confermare',
    room.internalNotes?.trim() && 'note interne',
  ].filter((part): part is string => Boolean(part));
};

/** Interior quote: the rooms, one row each, and the job photos at the end. */
export function QuotePreview({ quote, onAddRoom, onEditRoom, onRemoveRoom, onDuplicateRoom, onPhotoCommand, roomActionsDisabled, tools }: QuotePreviewProps) {
  const add = <Button variant={quote.rooms.length ? 'outline' : 'primary'} size="lg" disabled={roomActionsDisabled} onClick={onAddRoom}
    iconStart={<Plus size={18} aria-hidden />}>Aggiungi stanza</Button>;
  return (
    <div className="quote-stack">
      <section className="rooms measure-ui work-panel" aria-labelledby="rooms-title">
        <header className="work-panel__header">
          <h3 id="rooms-title" className="work-panel__title">Stanze</h3>
          {quote.rooms.length > 0 && <p className="work-panel__meta">{quote.rooms.length === 1 ? '1 stanza' : `${quote.rooms.length} stanze`}</p>}
          {tools}
        </header>
        {quote.rooms.length === 0 ? <div className="rooms__empty">
          <p>Misura la prima stanza: superficie e prezzo si calcolano da soli.</p>
          {add}
        </div> : <>
          <ul className="rooms__list">
            {quote.rooms.map(room => {
              const { totalCents, issues } = roomRows(room);
              return <li className="room-row" key={room.id}>
                <button className="room-row__open quote-room-open" type="button" disabled={roomActionsDisabled} onClick={() => onEditRoom(room)}>
                  <span className="room-row__text">
                    <span className="room-row__name">{room.name}</span>
                    <span className="room-row__meta spaced">{roomMeta(room).map((part, index) => <React.Fragment key={part}>{index > 0 && ' '}<span>{part}</span></React.Fragment>)}</span>
                    {issues[0] && <span className="room-row__issue" role="alert">{issues[0]}</span>}
                  </span>
                  <span className={`room-row__amount ${issues.length ? 'is-pending' : ''}`}>{issues.length ? 'Da completare' : money(totalCents / 100)}</span>
                </button>
                <Menu label={`Altre azioni per ${room.name}`} items={[
                  ...(onDuplicateRoom ? [{ id: 'duplicate', label: 'Duplica stanza', icon: <Copy size={18} />, disabled: roomActionsDisabled, onSelect: () => onDuplicateRoom(room.id) }] : []),
                  { id: 'remove', label: 'Elimina stanza', icon: <Trash2 size={18} />, tone: 'danger' as const, separated: true, disabled: roomActionsDisabled, onSelect: () => onRemoveRoom(room.id) },
                ]} />
              </li>;
            })}
          </ul>
          {add}
        </>}
      </section>
      <RenderingPhotosSection photos={quote.renderingPhotos || []} documentId={quote.id} onCommand={onPhotoCommand} />
    </div>
  );
}

export default QuotePreview;
