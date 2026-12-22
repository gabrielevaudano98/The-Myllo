import { ArrowRight, Copy, Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import type { CalculatedRoom, Quote } from '../../types';
import { totals, money } from '../domain/quote';
import { formatQuantity } from '../domain/format';
import { roomRows } from '../domain/roomLines';
import { CLIENT_NOTE_LABEL, INTERNAL_NOTE_LABEL, PENDING_NOTE_LABEL, hasPendingClientNote, publicRoomNote } from '../domain/roomNotes';
import { RenderingPhotosSection } from './RenderingPhotosSection';
import type { PhotoCommand } from '../domain/photoCommands';

interface DiscountFieldProps {
  discountText: string;
  discountError: string | null;
  onDiscountChange: (text: string) => void;
  disabled?: boolean;
}

interface QuoteSummaryProps extends DiscountFieldProps {
  quote: Quote;
  onChange: (patch: Partial<Quote>) => void;
  onNext: () => void;
}

interface QuotePreviewProps extends QuoteSummaryProps {
  roomActionsDisabled?: boolean;
  onAddRoom: () => void;
  onEditRoom: (room: CalculatedRoom) => void;
  onRemoveRoom: (id: string) => void;
  onDuplicateRoom?: (id: string) => void;
  onPhotoCommand: (command: PhotoCommand, removed: ReadonlySet<string>) => void;
  /** Inside the editor shell (#44): amounts and step actions live in the shared summary column. */
  embedded?: boolean;
}

export function QuoteDiscountField({ discountText, discountError, onDiscountChange, disabled }: DiscountFieldProps) {
  const errorId = useId();
  return (
    <div>
      <label className="quote-amount">
        Sconto (€)
        <input id="quote-discount" type="text" inputMode="decimal" value={discountText} disabled={disabled}
          aria-invalid={Boolean(discountError)} aria-describedby={discountError ? errorId : undefined}
          onChange={event => onDiscountChange(event.target.value)} />
      </label>
      {discountError && <p id={errorId} role="alert" className="quote-discount-error">{discountError}</p>}
    </div>
  );
}

export function QuoteSummary({ quote, onNext, discountText, discountError, onDiscountChange }: QuoteSummaryProps) {
  const { subtotal, totalCost } = totals(quote);
  return (
    <aside className="book quote-panel quote-summary">
      <h2>Importi</h2>
      <div className="quote-amount"><span>Subtotale</span><strong>{money(subtotal)}</strong></div>
      <QuoteDiscountField discountText={discountText} discountError={discountError} onDiscountChange={onDiscountChange} />
      <div className="quote-total">
        <span>Totale preventivo</span>
        <strong>{discountError ? 'Da verificare' : money(totalCost)}</strong>
      </div>
      <button type="button" className="action" disabled={Boolean(discountError)} onClick={onNext}>Prosegui alle note <ArrowRight size={17} aria-hidden /></button>
    </aside>
  );
}

export function QuotePreview({ quote, onAddRoom, onEditRoom, onRemoveRoom, onDuplicateRoom, onPhotoCommand, onChange, onNext, roomActionsDisabled, discountText, discountError, onDiscountChange, embedded }: QuotePreviewProps) {
  const rooms = (
      <div className="quote-stack">
        <section className="book quote-panel">
          <div className="quote-panel-header">
            <h2>Ambienti</h2>
            <button type="button" className="quiet" disabled={roomActionsDisabled} onClick={onAddRoom}><Plus size={18} aria-hidden /> Aggiungi ambiente</button>
          </div>
          {quote.rooms.length === 0 && <p className="quote-muted">Nessun ambiente aggiunto.</p>}
          {quote.rooms.map(room => {
            const { totalCents, issues } = roomRows(room);
            return (
            <div className="quote-room" key={room.id}>
              <button className="quote-room-open" type="button" disabled={roomActionsDisabled} onClick={() => onEditRoom(room)}>
                <span><strong>{room.name}</strong><small>{formatQuantity(room.totalArea, 'm²')} · {room.extras?.length ?? 0} lavorazioni</small>{issues[0] && <small role="alert">{issues[0]}</small>}
                </span>
                <b>{issues.length ? 'Da completare' : money(totalCents / 100)}</b>
              </button>
              {(publicRoomNote(room) || hasPendingClientNote(room) || room.internalNotes?.trim()) && <div className="quote-room-notes" style={{ flexBasis: '100%', paddingBottom: '.5rem' }}>
                {publicRoomNote(room) && <small style={{ display: "block" }} data-note="client"><b>{CLIENT_NOTE_LABEL}:</b> {publicRoomNote(room)}</small>}
                {hasPendingClientNote(room) && <small style={{ display: "block" }} data-note="pending"><b>{PENDING_NOTE_LABEL}:</b> {room.clientNotes}</small>}
                {room.internalNotes?.trim() && <small style={{ display: "block" }} data-note="internal"><b>{INTERNAL_NOTE_LABEL}:</b> {room.internalNotes}</small>}
              </div>}
              {onDuplicateRoom && <button type="button" className="quote-icon" aria-label={`Duplica stanza ${room.name}`} title="Duplica stanza"
                disabled={roomActionsDisabled} onClick={() => onDuplicateRoom(room.id)}><Copy size={18} aria-hidden /></button>}
              <button type="button" className="quote-icon" aria-label={`Elimina ambiente ${room.name}`} disabled={roomActionsDisabled} onClick={() => onRemoveRoom(room.id)}><Trash2 size={18} aria-hidden /></button>
            </div>
            );
          })}
        </section>
        <RenderingPhotosSection photos={quote.renderingPhotos || []} documentId={quote.id} onCommand={onPhotoCommand} />
      </div>
  );
  if (embedded) return rooms;
  return (
    <div className="quote-columns">
      {rooms}
      <QuoteSummary quote={quote} onChange={onChange} onNext={onNext} discountText={discountText} discountError={discountError} onDiscountChange={onDiscountChange} />
    </div>
  );
}

export default QuotePreview;
