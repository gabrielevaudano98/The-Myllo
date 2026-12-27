import React, { useState } from 'react';
import { CheckCheck, FileText, ListChecks, MailX, Send, UserPlus, X, type LucideIcon } from 'lucide-react';
import { Button } from '../../components/ui';
import type { StoryEvent, StoryKind } from '../domain/clientStory';
import { formatDay } from '../domain/quoteLifecycle';

const ICONS: Record<StoryKind, LucideIcon> = { client: UserPlus, quote: FileText, sent: Send, undelivered: MailX, accepted: CheckCheck, rejected: X, task: ListChecks };
const SHOWN = 5;

/** «Storia»: what happened with this customer, newest first. */
export const ClientStory: React.FC<{ events: readonly StoryEvent[]; onOpenQuote: (quoteId: string) => void }> = ({ events, onOpenQuote }) => {
  const [all, setAll] = useState(false);
  if (!events.length) return null;
  return <section className="client-card client-story" aria-labelledby="client-story-title">
    <h2 id="client-story-title" className="client-sheet__h2">Storia</h2>
    <ol className="client-story__list">
      {(all ? events : events.slice(0, SHOWN)).map(event => {
        const Icon = ICONS[event.kind];
        return <li key={event.id} className="client-story__event" data-kind={event.kind}>
          <span className="client-story__icon"><Icon aria-hidden="true" size={16} /></span>
          <span className="client-story__text">
            <span className="client-story__what">{event.text}</span>
            {event.about && (event.quoteId
              ? <button type="button" className="client-story__about" onClick={() => onOpenQuote(event.quoteId!)}>{event.about}</button>
              : <span className="client-story__about">{event.about}</span>)}
          </span>
          <time className="client-story__day" dateTime={event.on}>{formatDay(event.on)}</time>
        </li>;
      })}
    </ol>
    {events.length > SHOWN && <Button variant="ghost" className="client-sheet__more" aria-expanded={all} onClick={() => setAll(value => !value)}>{all ? 'Mostra meno' : `Mostra tutto (${events.length})`}</Button>}
  </section>;
};
