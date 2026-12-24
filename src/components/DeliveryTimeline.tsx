// Slot `quote-delivery` (docs/UI-SLOTS-004.md, #60). Presentation only: data in, callbacks out.
// Mounted under the share bar of the send step with toDeliveryEvents() from src/domain/delivery.ts.
import React from 'react';
import { AlertTriangle, Check, Clock } from 'lucide-react';
import { Button } from '../../components/ui';
import type { DeliveryEvent, DeliveryState } from '../domain/delivery';

export type { DeliveryEvent };

export interface DeliveryTimelineProps {
  /** null or empty → nothing is rendered. Newest first. */
  events: DeliveryEvent[] | null;
  onFixEmail?: () => void;
  onResend?: () => void;
}

const LABEL: Record<DeliveryState, string> = {
  sending: 'In consegna', delivered: 'Consegnata', bounced: 'Tornata indietro', failed: 'Non consegnata',
};

const when = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const time = (iso: string) => when.format(new Date(iso));

export const DeliveryTimeline: React.FC<DeliveryTimelineProps> = ({ events, onFixEmail, onResend }) => {
  if (!events?.length) return null;
  const [latest] = events;
  const failed = latest.state === 'bounced' || latest.state === 'failed';
  return (
    <section aria-label="Invii per email">
      <h3 className="m-0 text-base font-semibold text-ink">Email inviate</h3>
      <ul className="divide-y divide-line">
        {events.map(event => {
          const Icon = event.state === 'delivered' ? Check : event.state === 'sending' ? Clock : AlertTriangle;
          return (
            <li key={event.id} className="py-2 text-sm">
              <p className="text-ink-muted">A {event.to} · <time dateTime={event.at}>{time(event.at)}</time></p>
              <p className="flex items-start gap-2 text-ink">
                <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>
                  <span className="font-semibold">{LABEL[event.state]}</span>
                  {event.reason ? `: ${event.reason}` : ''}
                  {event.outcomeAt && event.state !== 'sending' && <> · <time dateTime={event.outcomeAt}>{time(event.outcomeAt)}</time></>}
                </span>
              </p>
            </li>
          );
        })}
      </ul>
      {failed && (onFixEmail || onResend) && (
        <div className="flex flex-wrap gap-2 py-2">
          {onFixEmail && <Button variant="outline" onClick={onFixEmail}>Correggi email</Button>}
          {onResend && <Button variant="ghost" onClick={onResend}>Invia di nuovo</Button>}
        </div>
      )}
    </section>
  );
};

export default DeliveryTimeline;
