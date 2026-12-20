import { customerMatches, customerDescriptor } from '../domain/customer';
import '../styles/registry.css';
import React from 'react';
import { Client } from '../../types';
import { Plus, Search, Trash2, ChevronRight } from 'lucide-react';
import { compareQuotesNewest, compareQuotesOldest, money, quoteKey, quoteLabel, matchKey } from '../domain/quote';

type Sort = 'newest' | 'oldest' | 'alphabetical' | 'alphabetical_reverse';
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
      <button className="action" onClick={documents ? () => { setSearchTerm(''); setDocuments(false); } : onCreateClient}><Plus size={18}/>{documents ? "Nuovo preventivo" : "Nuovo cliente"}</button>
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
      <button className="remove" aria-label={'Elimina cliente ' + info.name} onClick={() => onDeleteClient(info.id)}><Trash2 size={16}/></button>
    </div>)}
  </section>;
};
