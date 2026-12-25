import React, { useState } from 'react';
import { BellPlus, ChevronDown, ChevronRight } from 'lucide-react';
import { Button, Menu } from '../../components/ui';
import { BASIS_LABELS, type Amount, type CommercialQuote, type CommercialStats } from '../domain/commercialStats';
import { formatDay } from '../domain/quoteLifecycle';
import { money } from '../domain/quote';
import { useRole } from '../hooks/useRole';
import '../styles/home.css';

export interface HomeStatsProps {
  /** null = nothing was ever sent: an invitation, never zeros. */
  stats: CommercialStats | null;
  onOpen: (quoteId: string) => void;
  /** Absent = reminders not available on this server. */
  onRemind?: (quoteId: string, days: 3 | 7) => void;
  /** «Vedi andamento»: shown to the Titolare only. */
  onOpenStats?: () => void;
  now?: Date;
}

type Key = 'awaiting' | 'accepted';

function Amounts({ amounts }: { amounts: Amount[] | null }) {
  return <>{(amounts ?? []).map(a => <span key={a.basis} className="home-stat__amount"><strong>{money(a.cents / 100)}</strong> {BASIS_LABELS[a.basis]}</span>)}</>;
}

/** Tappable numbers (#66, #220): each one opens its amounts and its short list. Who to call today is in «Da fare», not here. */
export const HomeStats: React.FC<HomeStatsProps> = ({ stats, onOpen, onRemind, onOpenStats, now = new Date() }) => {
  const { isOwner } = useRole();
  const [open, setOpen] = useState<Key | null>(null);
  if (!stats) return <p className="home-muted home-stats-invite">Quando invii un preventivo, qui vedi chi deve ancora rispondere e cosa ti hanno accettato.</p>;
  const oldest = stats.awaiting.oldestDays ?? 0;
  const tiles: { key: Key; title: string; empty: string }[] = [
    { key: 'awaiting', title: 'In attesa di risposta', empty: 'Nessuno in attesa di risposta' },
    { key: 'accepted', title: 'Accettati negli ultimi 30 giorni', empty: 'Nessuno accettato negli ultimi 30 giorni' },
  ];
  const list: CommercialQuote[] = open ? stats[open].quotes : [];

  return <section className="home-section" aria-labelledby="home-stats-title">
    <div className="home-section-head">
      <h2 id="home-stats-title" className="home-h2">Preventivi inviati</h2>
      {isOwner && onOpenStats && <Button variant="ghost" onClick={onOpenStats}
        iconEnd={<ChevronRight size={18} aria-hidden="true" />}>Vedi andamento</Button>}
    </div>
    <ul className="home-stats">
      {tiles.map(tile => {
        const count = stats[tile.key].quotes.length;
        if (!count) return <li key={tile.key} className="home-stat home-stat--empty"><span className="home-muted">{tile.empty}</span></li>;
        return <li key={tile.key} className="home-stat">
          <button type="button" className="home-stat__button" aria-expanded={open === tile.key} aria-controls="home-stat-list"
            onClick={() => setOpen(open === tile.key ? null : tile.key)}>
            <strong className="home-stat__count">{count}</strong>
            <span className="home-stat__title">{tile.title}</span>
            <ChevronDown size={18} aria-hidden="true" className="home-stat__chevron" />
          </button>
        </li>;
      })}
    </ul>
    <div id="home-stat-list">
      {open && list.length > 0 && <>
      {(!!stats[open].amounts?.length || (open === 'awaiting' && oldest > 0)) && <p className="home-stat-sum">
        <Amounts amounts={stats[open].amounts} />
        {open === 'awaiting' && oldest > 0 && <span className="home-muted">Il più vecchio da {oldest === 1 ? '1 giorno' : `${oldest} giorni`}</span>}
      </p>}
      <ul className="home-list">
        {list.map(q => <li key={q.quoteId} className="home-todo">
          <button type="button" className="home-row home-todo__open" onClick={() => onOpen(q.quoteId)}>
            <span className="home-row__text">
              <span className="home-row__title">{q.clientName}</span>
              <span className="home-row__meta">{q.title}{open !== 'accepted' && q.record.followUpOn ? ` · richiamo ${formatDay(q.record.followUpOn, now)}` : ''}</span>
            </span>
            {q.amount && <span className="home-row__amount">{money(q.amount.cents / 100)}<span className="home-row__basis">{BASIS_LABELS[q.amount.basis]}</span></span>}
            <ChevronRight size={18} aria-hidden="true" className="home-row__chevron" />
          </button>
          {onRemind && open === 'awaiting' && !q.record.followUpOn && <Menu label={`Ricordami di richiamare ${q.clientName}`}
            trigger={<><BellPlus size={18} aria-hidden="true" /><span className="sr-only">Ricordami di richiamare {q.clientName}</span></>}
            items={([3, 7] as const).map(days => ({ id: `${days}`, label: `Richiamare tra ${days} giorni`, onSelect: () => onRemind(q.quoteId, days) }))} />}
        </li>)}
      </ul>
      </>}
    </div>
  </section>;
};

export default HomeStats;
