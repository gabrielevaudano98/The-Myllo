import React, { Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { DoorOpen, House, LayoutTemplate, PaintRoller, Plus, UserPlus } from 'lucide-react';
import { Button, Dialog, Field, InlineStatus, TextField } from '../../components/ui';
import { QuoteType, type Client, type QuoteTemplate } from '../../types';
import { useQuoteTemplates } from '../hooks/useQuoteTemplates';
import { importWithRetry } from '../services/chunkRecovery';

// Loaded on «Da modello» only: keeps templates/catalog code out of the initial bundle.
const TemplatePicker = React.lazy(() => importWithRetry(() => import('./TemplatePicker')).then(m => ({ default: m.TemplatePicker })));
import { customerDescriptor, validCustomerName, validCustomerPhone } from '../domain/customer';
import { DEFAULT_SUBJECT, NEW_QUOTE_TYPES, SUBJECT_MAX, suggestClients } from '../domain/newQuote';
import { SpacedText } from './SpacedText';
import '../styles/new-quote.css';

/** Who the quote is for: a client of the archive, or a new one staged with name and optional phone. */
export type NewQuoteTarget = { kind: 'existing'; clientId: string } | { kind: 'new'; id: string; name: string; phone?: string };

const TYPE_ICONS = { [QuoteType.INTERNI]: DoorOpen, [QuoteType.ESTERNI]: House, [QuoteType.GENERICA]: PaintRoller };
/** The title counter shows up only this close to the limit. */
const COUNTER_FROM = SUBJECT_MAX - 10;
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

/** What was already chosen for a quote while its client is written in the full form. */
export interface NewQuoteDraft { name: string; type: QuoteType; title: string | null; template: QuoteTemplate | null }

/** «Crea una copia»: the same sheet, with the client to keep or change and no job type to choose. */
export interface QuoteCopySource {
  quoteId: string;
  type: QuoteType;
  clientId: string;
  /** Title for a copy to the same client. */
  title: string;
  /** Title for another client: empty when the original names the first one. */
  otherTitle: string;
}

export interface NewQuoteDialogProps {
  open: boolean;
  /** Present: the sheet makes a copy of this quote. */
  copy?: QuoteCopySource;
  onClose: () => void;
  /** Archive/Home mode: pick one of these or add a new client inline. */
  clients?: Client[];
  /** Preselected client of `clients` (still changeable). */
  clientId?: string | null;
  /** Client sheet / row menu mode: the client is already known and not shown as a choice. */
  fixedClient?: { id: string; name: string };
  /** «Nuovo cliente»: the full client form, which then comes back here. */
  onNewClient?: (draft: NewQuoteDraft) => void;
  /** What was chosen before going to the client form. */
  draft?: NewQuoteDraft | null;
  /** Creates the quote (and the client if new) and opens the editor. Rejects on failure. */
  onCreate: (target: NewQuoteTarget, type: QuoteType, subject?: string, template?: QuoteTemplate) => Promise<void> | void;
}

/**
 * The one new-quote flow (#39, #42), used from Home, the quote archive, the client archive row
 * menu and the client sheet: who the job is for, what job it is and an already filled title in a
 * single sheet, then the editor. No mandatory wizard.
 *
 * - Each opening is a fresh sheet; the new client's id is fixed for that opening, so a retry after
 *   a partial failure replaces the staged customer instead of duplicating it.
 * - Errors are inline and focus the field to fix; on failure every typed value stays.
 */
export const NewQuoteDialog: React.FC<NewQuoteDialogProps> = props => props.open ? <NewQuoteSheet {...props} /> : null;

/** Phones: an on-screen keyboard overlays the layout, so the sheet is lifted above it (CSS vars). */
function useKeyboardInset() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement.style;
    const clear = () => { root.removeProperty('--new-quote-keyboard'); root.removeProperty('--new-quote-viewport'); };
    const sync = () => {
      const inset = Math.round(window.innerHeight - viewport.height - viewport.offsetTop);
      // Small differences are browser bars; a pinch zoom is not a keyboard.
      if (inset < 80 || viewport.scale > 1.01) { clear(); return; }
      root.setProperty('--new-quote-keyboard', `${inset}px`);
      root.setProperty('--new-quote-viewport', `${Math.round(viewport.height)}px`);
    };
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => { viewport.removeEventListener('resize', sync); viewport.removeEventListener('scroll', sync); clear(); };
  }, []);
}

type Choice = { kind: 'existing'; id: string } | { kind: 'new' } | null;

const NewQuoteSheet: React.FC<NewQuoteDialogProps> = ({ onClose, clients = [], clientId = null, fixedClient, onNewClient, draft, copy, onCreate }) => {
  // An empty archive needs a name field only; decided once, so a staged client cannot swap the form.
  const [emptyArchive] = useState(() => clients.length === 0);
  const [choice, setChoice] = useState<Choice>(() => clientId && clients.some(c => c.info.id === clientId) ? { kind: 'existing', id: clientId }
    : clients.length ? null : { kind: 'new' });
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  /** Copy only: name and phone of a new client written here, without leaving the open quote. */
  const [writingNew, setWritingNew] = useState(false);
  const [type, setType] = useState<QuoteType>(copy?.type ?? draft?.type ?? QuoteType.INTERNI);
  /** What the user wrote as title; null until the field is touched. */
  const [ownTitle, setOwnTitle] = useState<string | null>(draft?.title ?? null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  // On a short screen the message is below the fold, next to a button that seems to do nothing.
  const failureRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (failure) failureRef.current?.scrollIntoView({ block: 'nearest' }); }, [failure]);
  const [clientError, setClientError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  // «Da modello» (#54): only once the impresa has saved a template.
  const { templates } = useQuoteTemplates(!copy);
  const [template, setTemplate] = useState<QuoteTemplate | null>(draft?.template ?? null);
  const [pickingTemplate, setPickingTemplate] = useState(false);
  const submitting = useRef(false);
  const attemptId = useRef(newId());
  const nameInput = useRef<HTMLInputElement>(null);
  const phoneInput = useRef<HTMLInputElement>(null);
  const typeGroup = useRef<HTMLDivElement>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const formId = useId();
  useKeyboardInset();

  const chosen = choice?.kind === 'existing' ? clients.find(c => c.info.id === choice.id) : undefined;
  const isNew = choice?.kind === 'new';
  const split = !fixedClient && !emptyArchive && !copy;
  const sameClient = !!copy && chosen?.info.id === copy.clientId;
  // A name that matches nobody is a new client: its phone is asked right away, not after a second tap.
  const unknownName = !choice && !!name.trim() && !suggestClients(clients, name).matches.length;
  const suggestedTitle = (copy && (sameClient ? copy.title : copy.otherTitle)) || template?.content.subject?.slice(0, SUBJECT_MAX) || DEFAULT_SUBJECT[type];
  const title = ownTitle ?? suggestedTitle;

  const focusType = () => typeGroup.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  const later = (focus: () => void) => setTimeout(focus, 0);

  const pick = (id: string) => { setChoice({ kind: 'existing', id }); setClientError(''); later(copy ? () => changeButton.current?.focus() : focusType); };
  const addNew = () => { setName(name.trim()); setChoice({ kind: 'new' }); setClientError(''); later(() => phoneInput.current?.focus()); };
  const change = () => {
    if (!isNew) setName('');
    setChoice(null); setWritingNew(false); setClientError(''); setPhoneError('');
    later(() => nameInput.current?.focus());
  };
  const writeNew = () => { setName(name.trim()); setWritingNew(true); setChoice({ kind: 'new' }); setClientError(''); later(() => nameInput.current?.focus()); };
  const typed = (value: string) => { setName(value); if (clientError) setClientError(''); };

  const refuse = (message: string) => { setClientError(message); nameInput.current?.focus(); };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    let target: NewQuoteTarget;
    if (fixedClient) target = { kind: 'existing', clientId: fixedClient.id };
    else if (chosen) target = { kind: 'existing', clientId: chosen.info.id };
    else {
      if (!validCustomerName(name)) {
        refuse(emptyArchive || writingNew ? 'Inserisci il nome del cliente, ad esempio Maria Rossi' : 'Scegli un cliente o scrivi il nome di quello nuovo');
        return;
      }
      // A written name that matches nobody is a new client; with matches the user has to say which.
      if (!isNew && suggestClients(clients, name).matches.length) {
        refuse('Tocca un cliente nell’elenco, oppure «Nuovo cliente»');
        return;
      }
      if (!validCustomerPhone(phone)) {
        setPhoneError('Il numero sembra troppo corto: inserisci almeno 5 cifre.');
        phoneInput.current?.focus();
        return;
      }
      target = { kind: 'new', id: attemptId.current, name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}) };
    }
    submitting.current = true;
    setBusy(true);
    setFailure('');
    try {
      await onCreate(target, type, title.trim().slice(0, SUBJECT_MAX) || suggestedTitle, template ?? undefined);
    } catch {
      setFailure('Non riesco a creare ' + (copy ? 'la copia' : 'il preventivo') + '. I dati inseriti restano qui: controlla lo spazio disponibile e riprova.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const question = copy ? 'Per chi è la copia?' : 'Per chi è il lavoro?';
  const phoneField = <TextField ref={phoneInput} label="Telefono" optional value={phone} type="tel" inputMode="tel" autoComplete="off"
    enterKeyHint="done" error={phoneError || undefined} onChange={event => { setPhone(event.target.value); setPhoneError(''); }} />;

  return (
    <Dialog open onClose={onClose} dismissible={!busy} variant="sheet" size={split ? 'wide' : 'md'} className={`new-quote ${split ? 'new-quote--split' : ''}`} title={copy ? 'Crea una copia' : 'Nuovo preventivo'}
      description={copy ? 'Una nuova bozza con un altro numero e la data di oggi. L’originale resta com’è.' : fixedClient ? <>Per <strong className="new-quote__for">{fixedClient.name}</strong></> : undefined}
      footer={<>
        <Button variant="ghost" onClick={onClose} disabled={busy}>Annulla</Button>
        <Button type="submit" form={formId} loading={busy}>{busy ? 'Creazione…' : copy ? 'Crea copia' : 'Crea preventivo'}</Button>
      </>}>
      <form id={formId} className="new-quote__form" onSubmit={submit} noValidate>
        {!fixedClient && (chosen || (isNew && !emptyArchive && !writingNew) ? (
          <div className="new-quote__client" role="group" aria-label={question}>
            <span className="ui-field__label" aria-hidden="true">{question}</span>
            <div className="new-quote__chosen">
              <span className="new-quote__chosen-text">
                <span className="new-quote__name">{chosen ? chosen.info.name : name}</span>
                <SpacedText className="new-quote__meta" text={sameClient ? 'Stesso cliente' : chosen ? customerDescriptor(chosen.info) : 'Nuovo cliente'} />
              </span>
              <Button ref={changeButton} variant="ghost" onClick={change} disabled={busy}>Cambia</Button>
            </div>
            {isNew && phoneField}
          </div>
        ) : emptyArchive || writingNew ? (
          <div className="new-quote__client">
            <TextField ref={nameInput} label={writingNew ? 'Nome del nuovo cliente' : question} value={name} maxLength={120} autoComplete="off" autoCapitalize="words"
              enterKeyHint="next" placeholder="Es. Maria Rossi o Condominio Aurora" error={clientError || undefined} data-autofocus
              onChange={event => typed(event.target.value)} />
            {phoneField}
            {writingNew && <Button variant="ghost" className="new-quote__back" onClick={change} disabled={busy}>Scegli fra i tuoi clienti</Button>}
          </div>
        ) : (
          <ClientPicker question={question} inputRef={nameInput} clients={clients} query={name} error={clientError}
            onQuery={typed} onPick={pick} onCreateNew={addNew}
            onNewClient={copy ? writeNew : onNewClient ? () => onNewClient({ name: name.trim(), type, title: ownTitle, template }) : undefined}>
            {unknownName && phoneField}
          </ClientPicker>
        ))}

        <div className="new-quote__job">
        {!copy && <div className="new-quote__field">
          <span className="ui-field__label" id={`${formId}-type`}>Che lavoro è?</span>
          <div ref={typeGroup} className="new-quote__types" role="radiogroup" aria-labelledby={`${formId}-type`}>
            {NEW_QUOTE_TYPES.map(option => {
              const Icon = TYPE_ICONS[option.type];
              const id = `${formId}-${option.type}`;
              return (
                <label key={option.type} className="new-quote__type">
                  <input type="radio" name={`${formId}-type`} value={option.type} checked={type === option.type}
                    aria-labelledby={`${id}-name`} aria-describedby={`${id}-line`} onChange={() => setType(option.type)}
                    {...((fixedClient || chosen) && type === option.type ? { 'data-autofocus': true } : {})} />
                  <Icon aria-hidden="true" size={24} />
                  <span className="new-quote__type-text">
                    <span className="new-quote__name" id={`${id}-name`}>{option.label}</span>
                    <span className="new-quote__meta" id={`${id}-line`}>{option.line}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>}

        <TextField label={copy ? 'Titolo della copia' : 'Titolo del preventivo'} value={title} maxLength={SUBJECT_MAX} autoComplete="off" enterKeyHint="done"
          placeholder={suggestedTitle} hint={title.length >= COUNTER_FROM ? `${title.length}/${SUBJECT_MAX} caratteri` : undefined}
          onChange={event => setOwnTitle(event.target.value)} />

        {copy && <InlineStatus tone="info">
          {sameClient ? 'Si copiano lavori, misure, prezzi, sconto, testi e note. Le foto restano sull’originale.'
            : 'Si copiano lavori, misure, prezzi e testi. Non si copiano sconto, luogo del lavoro, note interne, foto e i testi con il nome del primo cliente.'}
        </InlineStatus>}
        {!copy && templates && (template ? (
          <InlineStatus tone="info" action={<Button variant="ghost" onClick={() => setTemplate(null)}>Togli modello</Button>}>
            Da modello: «{template.name}». I dati del cliente non vengono copiati.
          </InlineStatus>
        ) : pickingTemplate ? (
          <Suspense fallback={<InlineStatus tone="info">Carico i modelli…</InlineStatus>}>
            <TemplatePicker templates={templates} onUse={used => { setTemplate(used); setType(used.quoteType); setPickingTemplate(false); }} />
          </Suspense>
        ) : (
          <Button variant="ghost" className="new-quote__template" iconStart={<LayoutTemplate aria-hidden="true" size={18} />}
            onClick={() => setPickingTemplate(true)}>Da modello</Button>
        ))}
        {failure && <div ref={failureRef}><InlineStatus tone="danger">{failure}</InlineStatus></div>}
        </div>
      </form>
    </Dialog>
  );
};

/**
 * Client combobox (APG list pattern). The list sits in the flow and does not close on blur, so
 * nothing moves under the finger. While something is typed, Escape closes the list first (typing,
 * arrows or a tap open it again); on an empty field it closes the sheet like any dialog (#51).
 */
function ClientPicker({ question, inputRef, clients, query, error, onQuery, onPick, onCreateNew, onNewClient, children }: {
  question: string; inputRef: React.RefObject<HTMLInputElement>; clients: Client[]; query: string; error: string;
  onQuery: (value: string) => void; onPick: (id: string) => void; onCreateNew: () => void; onNewClient?: () => void; children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const [active, setActive] = useState(() => query.trim() ? 0 : -1);
  const listId = useId();
  const { matches, more } = useMemo(() => suggestClients(clients, query), [clients, query]);
  const text = query.trim();
  const count = matches.length + (text ? 1 : 0);
  const current = open && active >= 0 && active < count ? active : -1;
  const optionId = (index: number) => `${listId}-${index}`;
  const choose = (index: number) => index < matches.length ? onPick(matches[index].info.id) : onCreateNew();

  useEffect(() => {
    if (current >= 0) document.getElementById(`${listId}-${current}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [current, listId]);

  // Capture phase: it runs before the dialog's own Escape handler, which would close the sheet.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && open && text) {
      event.preventDefault(); event.stopPropagation(); setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      if (!count) return;
      setActive(event.key === 'ArrowDown' ? (current + 1) % count : (current <= 0 ? count : current) - 1);
    } else if (event.key === 'Enter' && current >= 0) {
      event.preventDefault(); choose(current);
    }
  };

  // Keeps the focus (and the phone keyboard) on the field while an option is tapped or clicked.
  const keepFocus = (event: React.MouseEvent) => event.preventDefault();
  const option = (index: number, extra: string, content: React.ReactNode, label?: string) => (
    <li id={optionId(index)} key={index < matches.length ? matches[index].info.id : 'new'} role="option" aria-selected={current === index} aria-label={label}
      className={`new-quote__option ${extra} ${current === index ? 'is-active' : ''}`} onMouseDown={keepFocus} onClick={() => choose(index)}>
      {content}
    </li>
  );

  return (
    <div className="new-quote__client">
      {/* First thing in the sheet: whoever has a new customer finds it before the list. */}
      <span className="ui-field__label" aria-hidden="true">{question}</span>
      {onNewClient && <Button className="new-quote__add" iconStart={<UserPlus aria-hidden="true" size={18} />} onClick={onNewClient}>Aggiungi nuovo cliente</Button>}
      <Field label={onNewClient ? 'Oppure cerca fra i tuoi clienti' : 'Cerca fra i tuoi clienti'} error={error || undefined}>
        {control => <input ref={inputRef} {...control} className="ui-input" type="text" role="combobox" aria-autocomplete="list"
          aria-expanded={open && count > 0} aria-controls={listId} aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          value={query} maxLength={120} autoComplete="off" autoCapitalize="words" spellCheck={false} enterKeyHint="next"
          placeholder="Nome, città o telefono" data-autofocus onKeyDownCapture={onKeyDown} onClick={() => setOpen(true)}
          onChange={event => { onQuery(event.target.value); setOpen(true); setActive(event.target.value.trim() ? 0 : -1); }} />}
      </Field>
      <ul id={listId} role="listbox" aria-label={text ? 'Clienti trovati' : 'Clienti recenti'} className="new-quote__options" hidden={!open || !count}>
        {matches.map((client, index) => option(index, '', <span className="new-quote__chosen-text">
          <span className="new-quote__name">{client.info.name}</span>
          <SpacedText className="new-quote__meta" text={customerDescriptor(client.info)} />
        </span>))}
        {text && option(matches.length, 'new-quote__option--new', <>
          <Plus aria-hidden="true" size={18} />
          <span className="new-quote__chosen-text">
            <span className="new-quote__name">Crea «<span className="new-quote__typed">{text}</span>»</span>
            <span className="new-quote__meta">Nuovo cliente</span>
          </span>
        </>, `Crea «${text}» come nuovo cliente`)}
      </ul>
      {open && more > 0 && <p className="new-quote__meta">Altri {more}: scrivi qualche lettera in più.</p>}
      <p className="sr-only" role="status">{text ? `${matches.length + more} ${matches.length + more === 1 ? 'cliente trovato' : 'clienti trovati'}` : ''}</p>
      {children}
    </div>
  );
}

export default NewQuoteDialog;
