import React, { useEffect, useRef, useState } from 'react';
import { Button, Dialog, InlineStatus, SegmentedControl, Select, TextField } from '../../components/ui';
import { QuoteType, type Client } from '../../types';
import { validCustomerName } from '../domain/customer';
import { recentClients } from '../domain/home';

export interface NewQuoteRequest {
  /** Existing client, or null with `newClientName` to create one with just the name. */
  clientId: string | null;
  newClientName?: string;
  type: QuoteType;
  subject?: string;
}

interface Props {
  open: boolean;
  clients: Client[];
  /** Preselected client (e.g. opened from a client's page). */
  clientId?: string | null;
  onClose: () => void;
  /** Creates the quote (and the client if new) and opens the editor. Rejects on failure. */
  onCreate: (request: NewQuoteRequest) => Promise<void>;
}

const types = [
  { value: QuoteType.INTERNI, label: 'Interni', hint: 'Pareti e soffitti, stanza per stanza' },
  { value: QuoteType.ESTERNI, label: 'Esterni', hint: 'Facciate: metri quadrati e lavorazioni' },
  { value: QuoteType.GENERICA, label: 'Altri lavori', hint: 'Ripristini e finiture a corpo, a ore o a m²' },
];

/**
 * First-quote path in one step (#42, spec #39): client (existing or just a
 * name), type of work, optional subject → editor. No mandatory wizard.
 */
export function NewQuoteDialog({ open, clients, clientId = null, onClose, onCreate }: Props) {
  const ordered = React.useMemo(() => recentClients(clients, clients.length), [clients]);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<QuoteType>(QuoteType.INTERNI);
  const [subject, setSubject] = useState('');
  const [nameError, setNameError] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const preset = clientId && clients.some(client => client.info.id === clientId) ? clientId : ordered[0]?.info.id ?? '';
    setMode(clients.length ? 'existing' : 'new');
    setSelected(preset);
    setName(''); setSubject(''); setType(QuoteType.INTERNI); setNameError(''); setFailure('');
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const creatingClient = mode === 'new' || !clients.length;
  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (submitting.current) return;
    if (creatingClient && !validCustomerName(name)) {
      setNameError('Inserisci il nome del cliente, ad esempio Maria Rossi');
      nameRef.current?.focus();
      return;
    }
    submitting.current = true;
    setBusy(true);
    setFailure('');
    try {
      await onCreate({
        clientId: creatingClient ? null : selected,
        newClientName: creatingClient ? name.trim() : undefined,
        type,
        subject: subject.trim() || undefined,
      });
    } catch {
      setFailure('Non riesco a creare il preventivo. I dati inseriti sono ancora qui: riprova.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const typeHint = types.find(option => option.value === type)?.hint;
  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} variant="sheet" title="Nuovo preventivo"
      description={clients.length ? 'Scegli il cliente e il tipo di lavoro: le misure le inserisci subito dopo.' : 'Ti servono solo il nome del cliente e il tipo di lavoro. Il resto lo aggiungi dopo.'}
      footer={<>
        <Button variant="ghost" onClick={onClose} disabled={busy}>Annulla</Button>
        <Button type="submit" form="new-quote-form" loading={busy}>Crea preventivo</Button>
      </>}>
      <form id="new-quote-form" className="new-quote" onSubmit={submit} noValidate>
        {clients.length > 0 && <SegmentedControl label="Cliente" value={mode} onChange={next => { setMode(next); setNameError(''); }}
          options={[{ value: 'existing', label: 'Già in archivio' }, { value: 'new', label: 'Nuovo cliente' }]} />}
        {creatingClient
          ? <TextField ref={nameRef} label={clients.length ? 'Nome del nuovo cliente' : 'Nome del cliente'} hint="Telefono e indirizzo puoi aggiungerli dopo"
            value={name} onChange={event => { setName(event.target.value); if (nameError) setNameError(''); }}
            error={nameError || undefined} autoComplete="off" autoCapitalize="words" enterKeyHint="next" data-autofocus />
          : <Select label="Cliente in archivio" value={selected} onChange={event => setSelected(event.target.value)}
            options={ordered.map(({ info }) => ({ value: info.id, label: info.city ? `${info.name} · ${info.city}` : info.name }))} />}
        <div className="new-quote__type">
          <SegmentedControl label="Tipo di lavoro" value={type} onChange={setType} options={types.map(({ value, label }) => ({ value, label }))} />
          <p className="ui-field__hint" aria-live="polite">{typeHint}</p>
        </div>
        <TextField label="Oggetto" optional hint="Ad esempio: Tinteggiatura appartamento" maxLength={55}
          value={subject} onChange={event => setSubject(event.target.value)} autoComplete="off" />
        {failure && <InlineStatus tone="danger">{failure}</InlineStatus>}
      </form>
    </Dialog>
  );
}

export default NewQuoteDialog;
