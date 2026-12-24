// «Andamento» (#66 C2, route #/andamento), Titolare only: how many quotes went out in a period, how
// many were accepted, the conversion and the amounts, with a drill-down to the documents.
// Built from the commercial data already on the device (useCommercialData): works offline.
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { BackLink } from '../components/BackLink';
import { IconButton, InlineStatus, SegmentedControl, Select } from '../../components/ui';
import { useSession } from '../contexts/SessionContext';
import { useRole } from '../hooks/useRole';
import { useCommercialData } from '../hooks/useCommercialData';
import { commercialQuotes, BASIS_LABELS, type Amount } from '../domain/commercialStats';
import { andamento, PERIOD_LABELS, STATE_LABELS, type Period, type StateFilter } from '../domain/andamento';
import { money } from '../domain/quote';
import { formatDay, romeDate } from '../domain/quoteLifecycle';
import type { Client } from '../../types';
import '../styles/catalog.css';
import '../styles/sites.css';

export interface AndamentoScreenProps {
  clients: Client[];
  backLabel: string | null;
  onBack: () => void;
  onOpenQuote: (quoteId: string) => void;
  /** Tests and fixtures: data and role given instead of read. */
  fixture?: { data: ReturnType<typeof useCommercialData>['data']; owner: boolean; now?: Date };
}

const ROW_STATE: Record<Exclude<StateFilter, 'all'>, string> = { waiting: 'In attesa', accepted: 'Accettato', rejected: 'Rifiutato', expired: 'Scaduto' };

function Amounts({ amounts }: { amounts: Amount[] | null }) {
  if (!amounts) return <span className="stats-tile__amount">Importo non disponibile offline</span>;
  return <>{amounts.map(a => <span key={a.basis} className="stats-tile__amount"><strong>{money(a.cents / 100)}</strong> {BASIS_LABELS[a.basis]}</span>)}</>;
}

export function AndamentoScreen({ clients, backLabel, onBack, onOpenQuote, fixture }: AndamentoScreenProps) {
  const { userId, workspaceId, provisional } = useSession();
  const role = useRole();
  const own = useCommercialData(userId, workspaceId ?? null, !fixture, !provisional);
  const data = fixture ? fixture.data : own.data;
  const owner = fixture ? fixture.owner : role.isOwner;
  const now = fixture?.now ?? new Date();
  const [period, setPeriod] = useState<Period>('month');
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState<StateFilter>('all');

  const header = <>
    {backLabel && <BackLink label={backLabel} onClick={onBack} />}
    <h1 className="catalog__title">Andamento</h1>
  </>;
  if (!owner) return <div className="catalog">{header}<InlineStatus tone="info">L’andamento lo vede solo il titolare dell’impresa.</InlineStatus></div>;
  if (!data) return <div className="catalog">{header}
    <p className="catalog__muted">Quando invii un preventivo, qui vedi quanti ne mandi, quanti ti accettano e per che importi.</p></div>;

  const result = andamento(commercialQuotes(clients, data.records), { period, state, offset }, now);
  return <div className="catalog">
    {header}
    <p className="catalog__intro">Preventivi inviati nel periodo e com’è andata. Non è il fatturato: sono gli importi dei preventivi.</p>
    <SegmentedControl label="Periodo" options={(Object.keys(PERIOD_LABELS) as Period[]).map(value => ({ value, label: PERIOD_LABELS[value] }))}
      value={period} onChange={value => { setPeriod(value); setOffset(0); }} />
    <div className="stats-period">
      <IconButton label="Periodo precedente" icon={<ChevronLeft size={20} aria-hidden="true" />} onClick={() => setOffset(offset + 1)} />
      <p className="stats-period__label" aria-live="polite">{result.range.label}</p>
      <IconButton label="Periodo successivo" icon={<ChevronRight size={20} aria-hidden="true" />} onClick={() => setOffset(Math.max(0, offset - 1))} disabled={offset === 0} />
    </div>

    {result.sent.count === 0
      ? <p className="catalog__muted">Nessun preventivo inviato in questo periodo.</p>
      : <ul className="stats-tiles" aria-label="Numeri del periodo">
        <li className="stats-tile"><span className="stats-tile__value">{result.sent.count}</span><span className="stats-tile__label">Inviati</span><Amounts amounts={result.sent.amounts} /></li>
        <li className="stats-tile"><span className="stats-tile__value">{result.accepted.count}</span><span className="stats-tile__label">Accettati</span><Amounts amounts={result.accepted.amounts} /></li>
        <li className="stats-tile"><span className="stats-tile__value">{result.conversionPct}%</span>
          <span className="stats-tile__label">Conversione: {result.accepted.count} accettati su {result.sent.count} inviati</span></li>
        <li className="stats-tile"><span className="stats-tile__value">{result.waiting}</span><span className="stats-tile__label">Senza risposta · {result.rejected} rifiutati</span></li>
      </ul>}

    {result.sent.count > 0 && <section className="catalog__group" aria-labelledby="stats-list-title">
      <h2 id="stats-list-title">Preventivi del periodo</h2>
      <Select label="Mostra" value={state} onChange={event => setState(event.target.value as StateFilter)}
        options={(Object.keys(STATE_LABELS) as StateFilter[]).map(value => ({ value, label: STATE_LABELS[value] }))} />
      {result.list.length ? <ul className="catalog__list">
        {result.list.map(q => <li key={q.quoteId}>
          <button type="button" className="catalog-row" onClick={() => onOpenQuote(q.quoteId)}>
            <span className="catalog-row__text">
              <span>{q.clientName}</span>
              <span className="catalog-row__meta">{q.title} · {ROW_STATE[q.state]}{q.record.lastSentAt ? ` · inviato ${formatDay(romeDate(q.record.lastSentAt), now)}` : ''}</span>
            </span>
            {q.amount && <span className="catalog-row__price">{money(q.amount.cents / 100)}</span>}
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </li>)}
      </ul> : <p className="catalog__muted">Nessun preventivo con questo stato nel periodo.</p>}
    </section>}
  </div>;
}

export default AndamentoScreen;
