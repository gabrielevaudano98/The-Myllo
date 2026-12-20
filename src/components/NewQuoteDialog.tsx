import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, Plus, Search } from 'lucide-react';
import { Button, Dialog, InlineStatus, SegmentedControl, TextField } from '../../components/ui';
import { QuoteType, type Client } from '../../types';
import { customerDescriptor, customerMatches, validCustomerName } from '../domain/customer';
import { quoteDay, TYPE_LABELS } from '../domain/quoteArchive';
import '../styles/registry.css';

export type NewQuoteTarget = { kind: 'existing'; clientId: string } | { kind: 'new'; id: string; name: string };

const TYPE_HINTS: Record<QuoteType, string> = {
  [QuoteType.INTERNI]: 'Stanza per stanza, con misure di pareti e soffitti',
  [QuoteType.ESTERNI]: 'Metratura totale e lavorazioni, senza stanze',
  [QuoteType.GENERICA]: 'Voci libere a corpo, a m² o a ore',
};
const TYPES = [QuoteType.INTERNI, QuoteType.ESTERNI, QuoteType.GENERICA];
const SUBJECT_MAX = 55;
const SEARCH_FROM = 6;
const NEW = '__new__';

const lastActivity = (c: Client) => Math.max(Date.parse(c.info.createdAt || '') || 0, ...c.quotes.map(quoteDay));
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

interface NewQuoteDialogProps {
  open: boolean;
  onClose: () => void;
  /** Archive mode: pick one of these or add a new client inline. */
  clients?: Client[];
  /** Client sheet mode: the client is already known. */
  fixedClient?: { id: string; name: string };
  onCreate: (target: NewQuoteTarget, type: QuoteType, subject?: string) => Promise<void> | void;
}

/**
 * One step before the editor (#39): client (existing or new, name only), work type and an
 * optional subject in a single sheet. The new client's id is fixed per opening, so a retry
 * after a partial failure replaces the staged customer instead of duplicating it.
 */
export const NewQuoteDialog: React.FC<NewQuoteDialogProps> = ({ open, onClose, clients = [], fixedClient, onCreate }) => {
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [type, setType] = useState<QuoteType>(QuoteType.INTERNI);
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const attemptId = useRef(newId());
  const nameInput = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const formId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!open) return;
    setQuery(''); setNewName(''); setType(QuoteType.INTERNI); setSubject(''); setFailure(''); setSubmitted(false); setBusy(false);
    setChoice(fixedClient ? fixedClient.id : clients.length ? null : NEW);
    attemptId.current = newId();
    // Reset only when the sheet opens; the client list may change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const ordered = useMemo(() => [...clients].sort((a, b) => lastActivity(b) - lastActivity(a) || a.info.name.localeCompare(b.info.name, 'it')), [clients]);
  const visible = useMemo(() => query.trim() ? ordered.filter(c => customerMatches(c.info, query)) : ordered, [ordered, query]);
  const isNew = choice === NEW;

  const clientError = !fixedClient && submitted
    ? choice === null ? 'Scegli un cliente oppure aggiungine uno nuovo'
      : isNew && !validCustomerName(newName) ? 'Inserisci il nome del nuovo cliente' : ''
    : '';

  const startNew = (name = '') => {
    setChoice(NEW);
    setSubmitted(false);
    if (name) setNewName(name);
    setTimeout(() => nameInput.current?.focus(), 0);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    if (!choice || (isNew && !validCustomerName(newName))) {
      if (isNew) nameInput.current?.focus();
      else optionsRef.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
      return;
    }
    const target: NewQuoteTarget = isNew ? { kind: 'new', id: attemptId.current, name: newName.trim() } : { kind: 'existing', clientId: choice };
    setBusy(true);
    setFailure('');
    try {
      await onCreate(target, type, subject.trim().slice(0, SUBJECT_MAX) || undefined);
    } catch {
      setFailure('Non riesco a creare il preventivo. Controlla lo spazio disponibile e riprova: i dati inseriti restano qui.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} variant="sheet" className="new-quote"
      title="Nuovo preventivo"
      description={fixedClient ? <>Per <strong className="new-quote__for">{fixedClient.name}</strong></> : 'Scegli il cliente e il tipo di lavoro, poi completi tutto nell’editor.'}
      footer={<>
        <Button variant="outline" onClick={onClose} disabled={busy}>Annulla</Button>
        <Button type="submit" form={formId} loading={busy}>{busy ? 'Creazione…' : 'Crea preventivo'}</Button>
      </>}>
      <form id={formId} className="new-quote__form" onSubmit={submit} noValidate>
        {!fixedClient && (
          <fieldset className="new-quote__client" aria-describedby={clientError ? errorId : undefined}>
            <legend className="ui-field__label">Cliente</legend>
            {clients.length >= SEARCH_FROM && !isNew && (
              <div className="arch-search arch-search--compact">
                <Search aria-hidden="true" size={18} />
                <input type="search" className="ui-input" aria-label="Cerca tra i clienti" placeholder="Nome, città o telefono"
                  value={query} autoComplete="off" spellCheck={false} onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (visible.length === 1) setChoice(visible[0].info.id); } }} />
              </div>
            )}
            <div ref={optionsRef} className="new-quote__options">
              <label className={`new-quote__option new-quote__option--new ${isNew ? 'is-checked' : ''}`}>
                <input type="radio" name="new-quote-client" checked={isNew} onChange={() => startNew(query.trim() && !visible.length ? query.trim() : '')} />
                <Plus aria-hidden="true" size={18} />
                <span className="new-quote__option-text"><span className="new-quote__option-name">Nuovo cliente</span>
                  <span className="new-quote__option-meta">Solo il nome: il resto lo aggiungi dopo</span></span>
              </label>
              {!isNew && visible.map(c => (
                <label key={c.info.id} className={`new-quote__option ${choice === c.info.id ? 'is-checked' : ''}`}>
                  <input type="radio" name="new-quote-client" checked={choice === c.info.id} onChange={() => setChoice(c.info.id)} />
                  <span className="new-quote__option-text"><span className="new-quote__option-name arch-clamp">{c.info.name}</span>
                    <span className="new-quote__option-meta">{customerDescriptor(c.info)}</span></span>
                </label>
              ))}
              {!isNew && query.trim() && !visible.length && (
                <p className="new-quote__none">Nessun cliente corrisponde a “{query.trim()}”.{' '}
                  <button type="button" className="new-quote__link" onClick={() => startNew(query.trim())}>Crea “{query.trim()}” come nuovo cliente</button></p>
              )}
            </div>
            {isNew && <TextField ref={nameInput} label="Nome del nuovo cliente" value={newName} autoComplete="off" maxLength={120}
              placeholder="Es. Maria Rossi o Condominio Aurora" onChange={event => setNewName(event.target.value)}
              error={clientError && isNew ? clientError : undefined} fieldClassName="new-quote__name" />}
            {isNew && clients.length > 0 && <Button variant="ghost" className="new-quote__back" onClick={() => { setChoice(null); setSubmitted(false); }}>Scegli un cliente esistente</Button>}
            {clientError && !isNew && <p id={errorId} role="alert" className="ui-field__error"><AlertCircle aria-hidden="true" size={16} /><span>{clientError}</span></p>}
          </fieldset>
        )}
        <div className="new-quote__type">
          <SegmentedControl label="Tipo di lavoro" value={type} onChange={setType}
            options={TYPES.map(value => ({ value, label: TYPE_LABELS[value] }))} />
          <p className="ui-field__hint" aria-live="polite">{TYPE_HINTS[type]}</p>
        </div>
        <TextField label="Oggetto" optional value={subject} maxLength={SUBJECT_MAX} autoComplete="off"
          hint={`Il titolo nell’elenco dei preventivi · ${subject.length}/${SUBJECT_MAX}`}
          placeholder="Es. Tinteggiatura appartamento 70 m²" onChange={event => setSubject(event.target.value)} />
        {failure && <InlineStatus tone="danger">{failure}</InlineStatus>}
      </form>
    </Dialog>
  );
};

export default NewQuoteDialog;
