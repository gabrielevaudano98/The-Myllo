import React, { Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, LayoutTemplate, Plus, Search } from 'lucide-react';
import { Button, Dialog, InlineStatus, SegmentedControl, TextField } from '../../components/ui';
import { QuoteType, type Client, type QuoteTemplate } from '../../types';
import { useQuoteTemplates } from '../hooks/useQuoteTemplates';
import { importWithRetry } from '../services/chunkRecovery';

// Loaded on «Da modello» only: keeps templates/catalog code out of the initial bundle.
const TemplatePicker = React.lazy(() => importWithRetry(() => import('./TemplatePicker')).then(m => ({ default: m.TemplatePicker })));
import { customerDescriptor, customerMatches, validCustomerName } from '../domain/customer';
import { quoteDay, TYPE_LABELS } from '../domain/quoteArchive';
import { QUOTE_TYPE_COPY } from '../domain/quoteSteps';
import '../styles/registry.css';

/** Who the quote is for: a client of the archive, or a new one staged with just the name. */
export type NewQuoteTarget = { kind: 'existing'; clientId: string } | { kind: 'new'; id: string; name: string };

const TYPES = [QuoteType.INTERNI, QuoteType.ESTERNI, QuoteType.GENERICA];
const SUBJECT_MAX = 55;
/** The client list gets a search field from this many clients. */
const SEARCH_FROM = 6;
const NEW = '__new__';

const lastActivity = (c: Client) => Math.max(Date.parse(c.info.createdAt || '') || 0, ...c.quotes.map(quoteDay));
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

export interface NewQuoteDialogProps {
  open: boolean;
  onClose: () => void;
  /** Archive/Home mode: pick one of these or add a new client inline (name only). */
  clients?: Client[];
  /** Preselected client of `clients` (still changeable). */
  clientId?: string | null;
  /** Client sheet / row menu mode: the client is already known and not shown as a choice. */
  fixedClient?: { id: string; name: string };
  /** Creates the quote (and the client if new) and opens the editor. Rejects on failure. */
  onCreate: (target: NewQuoteTarget, type: QuoteType, subject?: string, template?: QuoteTemplate) => Promise<void> | void;
}

/**
 * The one new-quote flow (#39, #42), used from Home, the quote archive, the client archive row
 * menu and the client sheet: client (existing or new, name only), work type and an optional
 * subject in a single sheet, then the editor. No mandatory wizard.
 *
 * - The new client's id is fixed per opening, so a retry after a partial failure replaces the
 *   staged customer instead of duplicating it.
 * - Errors are inline and focus the field to fix; on failure every typed value stays.
 */
export const NewQuoteDialog: React.FC<NewQuoteDialogProps> = ({ open, onClose, clients = [], clientId = null, fixedClient, onCreate }) => {
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [type, setType] = useState<QuoteType>(QuoteType.INTERNI);
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [choiceError, setChoiceError] = useState('');
  const [nameError, setNameError] = useState('');
  // «Da modello» (#54): only once the impresa has saved a template.
  const { templates } = useQuoteTemplates(open);
  const [template, setTemplate] = useState<QuoteTemplate | null>(null);
  const [pickingTemplate, setPickingTemplate] = useState(false);
  const submitting = useRef(false);
  const attemptId = useRef(newId());
  const nameInput = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const formId = useId();
  const errorId = useId();

  const hasClients = clients.length > 0;

  useEffect(() => {
    if (!open) return;
    setQuery(''); setNewName(''); setType(QuoteType.INTERNI); setSubject('');
    setFailure(''); setChoiceError(''); setNameError(''); setBusy(false); setTemplate(null); setPickingTemplate(false);
    const preset = clientId && clients.some(c => c.info.id === clientId) ? clientId : null;
    setChoice(fixedClient ? fixedClient.id : preset ?? (clients.length ? null : NEW));
    attemptId.current = newId();
    // Reset only when the sheet opens; the client list may change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const ordered = useMemo(() => [...clients].sort((a, b) => lastActivity(b) - lastActivity(a) || a.info.name.localeCompare(b.info.name, 'it')), [clients]);
  const visible = useMemo(() => query.trim() ? ordered.filter(c => customerMatches(c.info, query)) : ordered, [ordered, query]);
  const isNew = choice === NEW;

  const startNew = (name = '') => {
    setChoice(NEW);
    setChoiceError('');
    setNameError('');
    if (name) setNewName(name);
    setTimeout(() => nameInput.current?.focus(), 0);
  };

  const pick = (id: string) => { setChoice(id); setChoiceError(''); };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!fixedClient && !choice) {
      setChoiceError('Scegli un cliente oppure aggiungine uno nuovo');
      optionsRef.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
      return;
    }
    if (!fixedClient && isNew && !validCustomerName(newName)) {
      setNameError(hasClients ? 'Inserisci il nome del nuovo cliente, ad esempio Maria Rossi' : 'Inserisci il nome del cliente, ad esempio Maria Rossi');
      nameInput.current?.focus();
      return;
    }
    const target: NewQuoteTarget = fixedClient
      ? { kind: 'existing', clientId: fixedClient.id }
      : isNew ? { kind: 'new', id: attemptId.current, name: newName.trim() } : { kind: 'existing', clientId: choice! };
    submitting.current = true;
    setBusy(true);
    setFailure('');
    try {
      await onCreate(target, type, subject.trim().slice(0, SUBJECT_MAX) || undefined, template ?? undefined);
    } catch {
      setFailure('Non riesco a creare il preventivo. I dati inseriti restano qui: controlla lo spazio disponibile e riprova.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const description = fixedClient
    ? <>Per <strong className="new-quote__for">{fixedClient.name}</strong>: scegli il tipo di lavoro, le misure le inserisci subito dopo.</>
    : hasClients ? 'Scegli il cliente e il tipo di lavoro: le misure le inserisci subito dopo.'
      : 'Ti servono solo il nome del cliente e il tipo di lavoro. Il resto lo aggiungi dopo.';

  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} variant="sheet" className="new-quote"
      title="Nuovo preventivo" description={description}
      footer={<>
        <Button variant="ghost" onClick={onClose} disabled={busy}>Annulla</Button>
        <Button type="submit" form={formId} loading={busy}>{busy ? 'Creazione…' : 'Crea preventivo'}</Button>
      </>}>
      <form id={formId} className="new-quote__form" onSubmit={submit} noValidate>
        {!fixedClient && (hasClients ? (
          <fieldset className="new-quote__client" aria-describedby={choiceError ? errorId : undefined}>
            <legend className="ui-field__label">Cliente</legend>
            {clients.length >= SEARCH_FROM && !isNew && (
              <div className="arch-search arch-search--compact">
                <Search aria-hidden="true" size={18} />
                <input type="search" className="ui-input" aria-label="Cerca tra i clienti" placeholder="Nome, città o telefono"
                  value={query} autoComplete="off" spellCheck={false} onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (visible.length === 1) pick(visible[0].info.id); } }} />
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
                  <input type="radio" name="new-quote-client" checked={choice === c.info.id} onChange={() => pick(c.info.id)} />
                  <span className="new-quote__option-text"><span className="new-quote__option-name arch-clamp">{c.info.name}</span>
                    <span className="new-quote__option-meta">{customerDescriptor(c.info)}</span></span>
                </label>
              ))}
              {!isNew && query.trim() && !visible.length && (
                <p className="new-quote__none">Nessun cliente corrisponde a “{query.trim()}”.{' '}
                  <button type="button" className="new-quote__link" onClick={() => startNew(query.trim())}>Crea “{query.trim()}” come nuovo cliente</button></p>
              )}
            </div>
            {isNew && <NameField inputRef={nameInput} label="Nome del nuovo cliente" value={newName} error={nameError}
              onChange={value => { setNewName(value); if (nameError) setNameError(''); }} />}
            {isNew && <Button variant="ghost" className="new-quote__back" onClick={() => { setChoice(null); setNameError(''); }}>Scegli un cliente esistente</Button>}
            {choiceError && !isNew && <p id={errorId} role="alert" className="ui-field__error"><AlertCircle aria-hidden="true" size={16} /><span>{choiceError}</span></p>}
          </fieldset>
        ) : (
          <NameField inputRef={nameInput} label="Nome del cliente" value={newName} error={nameError} autoFocus
            onChange={value => { setNewName(value); if (nameError) setNameError(''); }} />
        ))}
        {templates && (template ? (
          <InlineStatus tone="info" action={<Button variant="ghost" onClick={() => setTemplate(null)}>Togli modello</Button>}>
            Da modello: «{template.name}». I dati del cliente non vengono copiati.
          </InlineStatus>
        ) : pickingTemplate ? (
          <Suspense fallback={<InlineStatus tone="info">Carico i modelli…</InlineStatus>}>
            <TemplatePicker templates={templates} onUse={chosen => {
              setTemplate(chosen); setType(chosen.quoteType); setPickingTemplate(false);
              if (!subject.trim() && chosen.content.subject) setSubject(chosen.content.subject.slice(0, SUBJECT_MAX));
            }} />
          </Suspense>
        ) : (
          <Button variant="ghost" className="new-quote__back" iconStart={<LayoutTemplate aria-hidden="true" size={18} />} onClick={() => setPickingTemplate(true)}>Da modello</Button>
        ))}
        <div className="new-quote__type">
          <SegmentedControl label="Tipo di lavoro" value={type} onChange={setType}
            options={TYPES.map(value => ({ value, label: TYPE_LABELS[value] }))} />
          <p className="ui-field__hint" aria-live="polite">{QUOTE_TYPE_COPY[type].description}</p>
        </div>
        <TextField label="Oggetto" optional value={subject} maxLength={SUBJECT_MAX} autoComplete="off"
          hint={`Il titolo nell’elenco dei preventivi · ${subject.length}/${SUBJECT_MAX}`}
          placeholder="Es. Tinteggiatura appartamento" onChange={event => setSubject(event.target.value)} />
        {failure && <InlineStatus tone="danger">{failure}</InlineStatus>}
      </form>
    </Dialog>
  );
};

function NameField({ inputRef, label, value, error, autoFocus, onChange }: {
  inputRef: React.RefObject<HTMLInputElement>; label: string; value: string; error: string; autoFocus?: boolean; onChange: (value: string) => void;
}) {
  return <TextField ref={inputRef} label={label} hint="Telefono e indirizzo puoi aggiungerli dopo" value={value} maxLength={120}
    autoComplete="off" autoCapitalize="words" enterKeyHint="next" placeholder="Es. Maria Rossi o Condominio Aurora"
    onChange={event => onChange(event.target.value)} error={error || undefined} fieldClassName="new-quote__name"
    {...(autoFocus ? { 'data-autofocus': true } : {})} />;
}

export default NewQuoteDialog;
