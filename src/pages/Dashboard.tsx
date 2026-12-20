import { customerMatches, customerDescriptor } from '../domain/customer';
import '../styles/registry.css';
import React from 'react';
import { Client } from '../../types';
import { Plus, Search, Trash2, MoreVertical, ChevronRight } from 'lucide-react';
import type { SortOption as Sort } from '../domain/clientSort';
import { compareQuotesNewest, compareQuotesOldest, money, quoteKey, quoteLabel, matchKey } from '../domain/quote';

interface DashboardProps {
  documents: boolean;
  setDocuments: (value: boolean) => void;
  onOpenQuote: (id: string, client: string) => void;
  filteredClients: Client[];
  searchTerm: string;
  setSearchTerm: (s: string) => void;
  sortOption: string;
  setSortOption: (v: Sort) => void;
  onCreateClient: () => void;
  onOpenClient: (clientId: string) => void;
  onDeleteClient: (clientId: string) => void;
}

const ClientMenu: React.FC<{ name: string; onDelete: () => void }> = ({ name, onDelete }) => {
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const menu = React.useRef<HTMLDivElement>(null);
  const id = React.useId();
  const close = (restoreFocus = true) => { setOpen(false); if (restoreFocus) trigger.current?.focus(); };
  React.useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (ev: PointerEvent) => {
      if (!menu.current?.contains(ev.target as Node) && !trigger.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
    // Move focus to the trigger first, so Tab continues from it instead of from <body>.
    else if (ev.key === 'Tab') { trigger.current?.focus(); setOpen(false); }
  };
  return <div className="client-menu" onKeyDown={onKey}>
    <button ref={trigger} type="button" className="remove" aria-label={'Altre azioni per ' + name}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(o => !o)}><MoreVertical size={18}/></button>
    {open && <div ref={menu} id={id} role="menu" aria-label={'Azioni per ' + name} className="client-menu-list">
      <button type="button" role="menuitem" aria-label={'Elimina cliente ' + name}
        onClick={() => { trigger.current?.focus(); setOpen(false); onDelete(); }}><Trash2 size={16}/>Elimina cliente</button>
    </div>}
  </div>;
};

export const Dashboard: React.FC<DashboardProps> = ({
  documents, setDocuments, onOpenQuote, filteredClients,
  searchTerm,
  setSearchTerm,
  sortOption,
  setSortOption,
  onCreateClient,
  onOpenClient,
  onDeleteClient
}) => {


  const term = matchKey(searchTerm);
  const rows = React.useMemo(() => {
    if (!documents) return [];
    const result = filteredClients.flatMap(({info, quotes}) => {
      const all = customerMatches(info, searchTerm);
      return quotes.filter(q => all || quoteKey(q).includes(term)).map(q => ({ info, q }));
    });
    if (sortOption === 'newest' || sortOption === 'oldest')
      result.sort((a,b) => (sortOption === 'newest' ? compareQuotesNewest : compareQuotesOldest)(a.q, b.q));
    return result;
  }, [documents, filteredClients, sortOption, term, searchTerm]);

  const count = documents ? rows.length : filteredClients.length;
  return <section className="book registry">
    <div className="line">
      <h1>{documents ? 'Preventivi' : 'Clienti'}</h1>
      <button className="action" id={documents ? undefined : 'new-client-action'} onClick={documents ? () => { setSearchTerm(''); setDocuments(false); } : onCreateClient}><Plus size={18}/>{documents ? "Nuovo preventivo" : "Nuovo cliente"}</button>
    </div>
    <div className="line controls">
      <label><Search size={19}/><input type="search" aria-label="Cerca cliente, città, telefono, oggetto o numero preventivo"
        placeholder="Cliente, città o preventivo" value={searchTerm} onChange={ev => setSearchTerm(ev.target.value)}/></label>
      <select aria-label="Ordina elenco" value={sortOption} onChange={ev => setSortOption(ev.target.value as Sort)}>
        <option value="newest">Più recenti</option><option value="oldest">Meno recenti</option>
        <option value="alphabetical">Cliente A–Z</option><option value="alphabetical_reverse">Cliente Z–A</option>
      </select>
    </div>
    <p className="caption" role="status">{count} {count === 1 ? 'risultato' : 'risultati'}</p>
    {!count && <div className="blank">{term ? <>Nessuna corrispondenza. <button className="quiet" onClick={() => setSearchTerm('')}>Cancella ricerca</button></>
      : documents ? <button className="quiet" onClick={() => { setSearchTerm(''); setDocuments(false); }}>Scegli un cliente per creare il primo preventivo →</button>
      : 'Aggiungi il primo cliente per preparare un preventivo.'}</div>}
    {documents ? rows.map(({info,q}) => <div className="entry" key={q.id}>
      <button onClick={() => onOpenQuote(q.id,info.id)}>
        <span><strong>{q.subject || 'Preventivo ' + quoteLabel(q)}</strong><small>{info.name} · {quoteLabel(q)} · {q.date}</small></span>
        <b>{money(q.totalCost)}</b><ChevronRight size={17}/>
      </button></div>) : filteredClients.map(({info,quotes}) => <div className="entry" key={info.id} data-client-id={info.id}>
      <button onClick={() => onOpenClient(info.id)} aria-label={'Apri cliente ' + info.name + ', ' + customerDescriptor(info)}>
        <i aria-hidden>{info.name.slice(0,1)}</i>
        <span><strong>{info.name}</strong><small>{customerDescriptor(info)}</small></span>
        <small>{quotes.length} {quotes.length === 1 ? 'preventivo' : 'preventivi'}</small><ChevronRight size={17}/>
      </button>
      <ClientMenu name={info.name} onDelete={() => onDeleteClient(info.id)}/>
    </div>)}
  </section>;
};
