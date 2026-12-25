import React from 'react';
import { BellPlus, ChevronRight } from 'lucide-react';
import { Button, Menu } from '../../components/ui';
import { BASIS_LABELS, type CommercialStats } from '../domain/commercialStats';
import { formatDay } from '../domain/quoteLifecycle';
import { money } from '../domain/quote';
import { useRole } from '../hooks/useRole';
import { HomeRows } from './HomeRows';
import '../styles/home.css';

export interface HomeStatsProps {
  kind: 'awaiting' | 'accepted';
  stats: CommercialStats;
  onOpen: (quoteId: string) => void;
  /** Absent = reminders not available on this server. */
  onRemind?: (quoteId: string, days: 3 | 7) => void;
  /** «Vedi andamento»: shown to the Titolare only. */
  onOpenStats?: () => void;
  now?: Date;
}

const VISIBLE = 4;
const TEXT = {
  awaiting: { title: 'In attesa di risposta', empty: 'Nessun preventivo in attesa di risposta.' },
  accepted: { title: 'Accettati negli ultimi 30 giorni', empty: 'Nessun preventivo accettato negli ultimi 30 giorni.' },
};

/** Sent quotes on the home (#66, #220): amounts and short list of one state. Who to call today is in «Da fare», not here. */
export const HomeStats: React.FC<HomeStatsProps> = ({ kind, stats, onOpen, onRemind, onOpenStats, now = new Date() }) => {
  const { isOwner } = useRole();
  const { quotes, amounts } = stats[kind];
  const oldest = kind === 'awaiting' ? stats.awaiting.oldestDays ?? 0 : 0;

  return <>
    <h2 className="home-h2 home-panel__title">{TEXT[kind].title}</h2>
    {!quotes.length && <p className="home-muted">{TEXT[kind].empty}</p>}
    {(!!amounts?.length || oldest > 0) && <p className="home-stat-sum">
      {(amounts ?? []).map(a => <span key={a.basis} className="home-stat__amount"><strong>{money(a.cents / 100)}</strong> {BASIS_LABELS[a.basis]}</span>)}
      {oldest > 0 && <span className="home-muted">Il più vecchio da {oldest === 1 ? '1 giorno' : `${oldest} giorni`}</span>}
    </p>}
    {quotes.length > 0 && <HomeRows id={`home-${kind}-list`} items={quotes} visible={VISIBLE}>
      {q => <li key={q.quoteId} className="home-todo">
        <button type="button" className="home-row home-todo__open" onClick={() => onOpen(q.quoteId)}>
          <span className="home-row__text">
            <span className="home-row__title">{q.clientName}</span>
            <span className="home-row__meta">{q.title}{kind === 'awaiting' && q.record.followUpOn ? ` · richiamo ${formatDay(q.record.followUpOn, now)}` : ''}</span>
          </span>
          {q.amount && <span className="home-row__amount">{money(q.amount.cents / 100)}<span className="home-row__basis">{BASIS_LABELS[q.amount.basis]}</span></span>}
        </button>
        {onRemind && kind === 'awaiting' && !q.record.followUpOn && <Menu label={`Ricordami di richiamare ${q.clientName}`}
          trigger={<><BellPlus size={18} aria-hidden="true" /><span className="sr-only">Ricordami di richiamare {q.clientName}</span></>}
          items={([3, 7] as const).map(days => ({ id: `${days}`, label: `Richiamare tra ${days} giorni`, onSelect: () => onRemind(q.quoteId, days) }))} />}
      </li>}
    </HomeRows>}
    {isOwner && onOpenStats && <Button variant="ghost" className="home-more" onClick={onOpenStats}
      iconEnd={<ChevronRight size={18} aria-hidden="true" />}>Vedi andamento</Button>}
  </>;
};

export default HomeStats;
