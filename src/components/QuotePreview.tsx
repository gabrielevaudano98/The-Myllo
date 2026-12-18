import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import type { CalculatedRoom, Quote } from '../types';
import { totals, quoteDiscount, money, roomTotals } from '../domain/quote';
import { NumberInput } from './ui/NumberInput';
import { RenderingPhotosSection } from './RenderingPhotosSection';

interface QuoteSummaryProps {
  quote: Quote;
  onChange: (patch: Partial<Quote>) => void;
  onNext: () => void;
}

interface QuotePreviewProps extends QuoteSummaryProps {
  roomActionsDisabled?: boolean;
  onAddRoom: () => void;
  onEditRoom: (room: CalculatedRoom) => void;
  onRemoveRoom: (id: string) => void;
}

export function QuoteSummary({ quote, onChange, onNext }: QuoteSummaryProps) {
  const { subtotal, totalCost } = totals(quote);
  return (
    <aside className="book quote-panel quote-summary">
      <h2>Importi</h2>
      <div className="quote-amount"><span>Subtotale</span><strong>{money(subtotal)}</strong></div>
      <label className="quote-amount">
        Sconto (€)
        <NumberInput value={quote.discount || 0} onChange={value => onChange({ discount: quoteDiscount(value) })} />
      </label>
      <div className="quote-total">
        <span>Totale preventivo</span>
        <strong>{money(totalCost)}</strong>
      </div>
      <button type="button" className="action" onClick={onNext}>Prosegui alle note <ArrowRight size={17} aria-hidden /></button>
    </aside>
  );
}

export function QuotePreview({ quote, onAddRoom, onEditRoom, onRemoveRoom, onChange, onNext, roomActionsDisabled }: QuotePreviewProps) {
  return (
    <div className="quote-columns">
      <div className="quote-stack">
        <section className="book quote-panel">
          <div className="quote-panel-header">
            <h2>Ambienti</h2>
            <button type="button" className="quiet" disabled={roomActionsDisabled} onClick={onAddRoom}><Plus size={18} aria-hidden /> Aggiungi ambiente</button>
          </div>
          {quote.rooms.length === 0 && <p className="quote-muted">Nessun ambiente aggiunto.</p>}
          {quote.rooms.map(room => (
            <div className="quote-room" key={room.id}>
              <button className="quote-room-open" type="button" disabled={roomActionsDisabled} onClick={() => onEditRoom(room)}>
                <span><strong>{room.name}</strong><small>{room.totalArea.toLocaleString('it-IT', { maximumFractionDigits: 2 })} m² · {room.extras?.length ?? 0} lavorazioni</small></span>
                <b>{money(roomTotals(room).totalCents / 100)}</b>
              </button>
              <button type="button" className="quote-icon" aria-label={`Elimina ambiente ${room.name}`} disabled={roomActionsDisabled} onClick={() => onRemoveRoom(room.id)}><Trash2 size={18} aria-hidden /></button>
            </div>
          ))}
        </section>
        <RenderingPhotosSection photos={quote.renderingPhotos || []} onChange={renderingPhotos => onChange({ renderingPhotos })} />
      </div>
      <QuoteSummary quote={quote} onChange={onChange} onNext={onNext} />
    </div>
  );
}

export default QuotePreview;
