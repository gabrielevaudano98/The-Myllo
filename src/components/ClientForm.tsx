import React, { useEffect, useId, useRef, useState } from 'react';
import { Building2, ChevronDown, User, X } from 'lucide-react';
import type { ClientInfo } from '../../types';
import {
  customerDescriptor, findCustomerDuplicates, inferCustomerKind, normalizeCustomerName,
  validCustomerEmail, validCustomerName, validCustomerPhone, type CustomerKind, type DuplicateReason,
} from '../domain/customer';
import { Button, Dialog, IconButton, InlineStatus, SegmentedControl, Select, TextField } from '../../components/ui';
import { BackLink } from './BackLink';
import { useSessionDraft } from '../hooks/useSessionDraft';
import '../styles/customer-form.css';

interface ClientFormProps {
  initialData?: ClientInfo;
  existingClients?: readonly ClientInfo[];
  onSave: (info: ClientInfo) => void | Promise<void>;
  /** Creation only: saves and goes straight to the new-quote sheet for this client. */
  onSaveAndQuote?: (info: ClientInfo) => void | Promise<void>;
  onCancel: () => void;
  /** A name already typed elsewhere. */
  initialName?: string;
  /** The customer is for a quote being made: the way back to it, above the title. */
  backLabel?: string;
  /** Opens a possible duplicate. Offered only when provided; unsaved changes are confirmed first. */
  onOpenExisting?: (client: ClientInfo) => void;
}

const LANG_OPTIONS = [
  { value: 'it', label: 'Italiano' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'de', label: 'Deutsch' },
  { value: 'pl', label: 'Polski' },
];

const EMPTY_INFO = {
  name: '', address: '', city: '', zip: '', province: '',
  taxId: '', email: '', phone: '', pdfLanguage: 'it',
};
type Fields = typeof EMPTY_INFO;
type FieldName = keyof Fields;
type Identity = Pick<ClientInfo, 'id' | 'createdAt'>;
type ValidatedField = 'name' | 'phone' | 'email';
const DETAIL_FIELDS: FieldName[] = ['address', 'city', 'zip', 'province', 'taxId'];
const readFields = (info?: ClientInfo): Fields => ({
  ...EMPTY_INFO,
  ...Object.fromEntries(Object.keys(EMPTY_INFO).map(key => [key, info?.[key as FieldName] || EMPTY_INFO[key as FieldName]])),
});
const fieldId = (field: FieldName) => `client-${field === 'taxId' ? 'tax' : field}`;

const REASON_COPY: Record<DuplicateReason, string> = {
  name: 'lo stesso nome', email: 'la stessa email', phone: 'lo stesso telefono',
};
const joinReasons = (reasons: DuplicateReason[]) => reasons.map(reason => REASON_COPY[reason]).join(' e ');

export const ClientForm: React.FC<ClientFormProps> = ({ initialData, existingClients = [], onSave, onSaveAndQuote, onCancel, initialName = '', backLabel, onOpenExisting }) => {
  const isEditing = !!initialData;
  const [initialFields, setInitialFields] = useState(() => readFields(initialData));
  const [info, setInfo] = useState(() => initialData ? readFields(initialData) : { ...EMPTY_INFO, name: initialName });
  const [initialKind] = useState<CustomerKind>(() => inferCustomerKind(initialData || {}));
  const [kind, setKind] = useState(initialKind);
  const [detailsOpen, setDetailsOpen] = useState(() => DETAIL_FIELDS.some(key => Boolean(initialData?.[key as keyof ClientInfo])));
  const [touched, setTouched] = useState<Partial<Record<ValidatedField, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const submitting = useRef(false);
  // Keep the intended identity for retries in the same form. Persistence also
  // needs to reuse this identity; the form alone does not ensure server deduplication.
  const identity = useRef<Identity | null>(null);
  const summary = useRef<HTMLDivElement>(null);
  const detailsId = useId();
  const isCompany = kind === 'company';

  const errors: Partial<Record<ValidatedField, string>> = {};
  if (!validCustomerName(info.name)) errors.name = isCompany ? 'Inserisci la ragione sociale.' : 'Inserisci un nome.';
  if (!validCustomerPhone(info.phone)) errors.phone = 'Il numero sembra troppo corto: inserisci almeno 5 cifre.';
  if (!validCustomerEmail(info.email)) errors.email = 'Email non valida: controlla la chiocciola e il dominio, ad esempio nome@dominio.it.';
  const shown = (field: ValidatedField) => (touched[field] || submitted) ? errors[field] : undefined;
  const summaryItems = (submitted ? (['name', 'phone', 'email'] as const) : []).filter(field => errors[field]);
  const labels: Record<ValidatedField, string> = {
    name: isCompany ? 'Ragione sociale' : 'Nome e cognome', phone: 'Telefono', email: 'Email',
  };

  const dirty = Object.keys(EMPTY_INFO).some(key => info[key as FieldName] !== initialFields[key as FieldName]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // #4: what was being written when the session ended comes back to the same account only.
  const [recovered, setRecovered] = useState(false);
  const discardRecovery = useSessionDraft<{ info: Fields; kind: CustomerKind; identity: Identity | null }>('client', initialData?.id ?? 'new',
    () => dirty || kind !== initialKind ? { info, kind, identity: identity.current } : null,
    kept => {
      // Something is already being typed here: the copy stays for the next opening.
      if (dirty) return;
      void discardRecovery();
      identity.current = kept.identity;
      setInfo(kept.info); setKind(kept.kind);
      if (DETAIL_FIELDS.some(key => Boolean(kept.info[key]))) setDetailsOpen(true);
      setRecovered(true);
    });

  const handleChange = (field: FieldName, value: string) => setInfo(current => ({ ...current, [field]: value }));
  const bind = (field: FieldName) => ({
    value: info[field],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => handleChange(field, event.target.value),
  });
  const blur = (field: ValidatedField) => (event: React.FocusEvent<HTMLElement>) => {
    // Focus moving to Save/Cancel/Close: the submit validates anyway, and an error appearing on
    // mousedown would shift the button away from the pointer and swallow the click.
    const next = event.relatedTarget;
    if (next instanceof Element && next.closest('.customer-form__bar, .customer-form__header')) return;
    setTouched(current => ({ ...current, [field]: true }));
    setAnnouncement(errors[field] ? `${labels[field]}: ${errors[field]}` : '');
  };

  /** Runs `action` now, or after the user confirms leaving when there are unsaved changes. */
  const leave = (action: () => void) => {
    if (submitting.current) return;
    if (!dirty) action(); else setPendingLeave(() => action);
  };

  const save = async (persist: ClientFormProps['onSave']) => {
    if (submitting.current) return;
    setSubmitted(true);
    if (Object.keys(errors).length) {
      requestAnimationFrame(() => summary.current?.focus());
      return;
    }
    submitting.current = true;
    setIsSaving(true);
    setSaveError('');
    identity.current ??= {
      id: initialData?.id ?? (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 11)),
      createdAt: initialData?.createdAt || new Date().toISOString(),
    };
    const clientData: ClientInfo = {
      ...info, ...identity.current,
      name: normalizeCustomerName(info.name),
      email: info.email.trim(),
    };
    try {
      await persist(clientData);
      setInitialFields(info);
      // An older copy left aside must not come back over what was just saved for this customer.
      if (initialData?.id) void discardRecovery();
    } catch {
      setSaveError('Non è stato possibile salvare il cliente. Quello che hai scritto è ancora qui: riprova.');
    } finally {
      submitting.current = false;
      setIsSaving(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void save(onSave);
  };

  const focusField = (field: ValidatedField) => (event: React.MouseEvent) => {
    event.preventDefault();
    const input = document.getElementById(fieldId(field));
    input?.focus();
    input?.scrollIntoView?.({ block: 'center' });
  };

  const duplicates = findCustomerDuplicates(existingClients, info, [initialData?.id, identity.current?.id]);
  const unknownLanguage = !LANG_OPTIONS.some(option => option.value === info.pdfLanguage);
  const filled = DETAIL_FIELDS.filter(key => info[key].trim()).length + (info.pdfLanguage !== 'it' ? 1 : 0);
  const shownDuplicates = duplicates.slice(0, 3);

  return <div className="customer-form">
    {backLabel && <BackLink label={backLabel} onClick={() => leave(onCancel)} disabled={isSaving} className="customer-form__back" />}
    <header className="customer-form__header">
      <div>
        <h1>{isEditing ? 'Modifica cliente' : 'Nuovo cliente'}</h1>
        {!isEditing && <p>Basta il nome.</p>}
      </div>
      <IconButton label="Chiudi" variant="outline" icon={<X size={20} />}
        onClick={() => leave(onCancel)} disabled={isSaving} />
    </header>

    <form onSubmit={handleSubmit} noValidate aria-busy={isSaving}>
      <fieldset disabled={isSaving} className="customer-form__fields">
        <legend className="sr-only">Dati del cliente</legend>
        {summaryItems.length > 0 && <div ref={summary} tabIndex={-1} role="alert" className="customer-form__summary">
          <InlineStatus tone="danger" live="off"
            title={summaryItems.length === 1 ? 'C’è un campo da correggere' : `Ci sono ${summaryItems.length} campi da correggere`}>
            <ul>
              {summaryItems.map(field => <li key={field}>
                <a href={`#${fieldId(field)}`} onClick={focusField(field)}>{labels[field]}</a>
                {': '}{errors[field]}
              </li>)}
            </ul>
          </InlineStatus>
        </div>}

        {recovered && dirty && <InlineStatus tone="info">Abbiamo recuperato quello che stavi scrivendo.</InlineStatus>}

        <SegmentedControl label="Tipo di cliente" hideLabel className="customer-form__kind" options={[
          { value: 'person', label: 'Persona', icon: <User size={18} /> },
          { value: 'company', label: 'Azienda', icon: <Building2 size={18} /> },
        ]} value={kind} onChange={setKind} />

        <TextField id={fieldId('name')} label={labels.name} {...bind('name')}
          type="text" autoComplete={isCompany ? 'organization' : 'name'} autoCapitalize="words" spellCheck={false}
          enterKeyHint="next" autoFocus aria-required="true" error={shown('name')} onBlur={blur('name')} />

        <div className="customer-form__pair">
          <TextField id={fieldId('phone')} label="Telefono" optional {...bind('phone')}
            type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next"
            error={shown('phone')} onBlur={blur('phone')} />
          <TextField id={fieldId('email')} label="Email" optional {...bind('email')}
            type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
            enterKeyHint="done" error={shown('email')} onBlur={blur('email')} />
        </div>

        <div aria-live="polite">
          {duplicates.length > 0 && <InlineStatus tone="warning" live="off" title="Possibile duplicato.">
            <p>{duplicates.length === 1
              ? 'Hai già un cliente con questi dati. Puoi salvare comunque.'
              : `Hai già ${duplicates.length} clienti con questi dati. Puoi salvare comunque.`}</p>
            <ul className="customer-form__duplicates">
              {shownDuplicates.map(({ client, reasons }) => <li key={client.id}>
                <span><strong>{client.name}</strong> ha {joinReasons(reasons)}<br />
                  <span className="customer-form__meta">{customerDescriptor(client)}</span></span>
                {onOpenExisting && <Button variant="outline" aria-label={`Apri cliente esistente: ${client.name}`}
                  onClick={() => leave(() => onOpenExisting(client))}>Apri cliente esistente</Button>}
              </li>)}
            </ul>
          </InlineStatus>}
        </div>

        <section className="customer-form__details" aria-label="Dati facoltativi">
          <h2>
            <button type="button" className="customer-form__disclosure" aria-expanded={detailsOpen}
              aria-controls={detailsId} onClick={() => setDetailsOpen(open => !open)}>
              <span className="customer-form__disclosure-copy">
                <span className="customer-form__disclosure-title">{filled ? 'Indirizzo e dati fiscali' : 'Aggiungi indirizzo e dati fiscali'}</span>
                {filled > 0 && <span className="customer-form__meta">{filled} {filled === 1 ? 'dato inserito' : 'dati inseriti'}</span>}
              </span>
              <ChevronDown size={20} aria-hidden="true" />
            </button>
          </h2>
          <div id={detailsId} className="customer-form__details-body" hidden={!detailsOpen}>
            <TextField id={fieldId('address')} label="Indirizzo" {...bind('address')}
              autoComplete="street-address" autoCapitalize="words" enterKeyHint="next" />
            <div className="customer-form__locality">
              <TextField id={fieldId('city')} label="Città" {...bind('city')} autoComplete="address-level2" autoCapitalize="words" />
              <TextField id={fieldId('zip')} label="CAP" {...bind('zip')} autoComplete="postal-code" autoCapitalize="characters" />
              <TextField id={fieldId('province')} label="Provincia / Regione" {...bind('province')}
                autoComplete="address-level1" autoCapitalize="words" />
            </div>
            <TextField id={fieldId('taxId')} label={isCompany ? 'Partita IVA' : 'Codice fiscale'}
              {...bind('taxId')} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              hint="Per la fattura. Va bene anche un identificativo estero." />
            <Select id="client-language" label="Lingua del preventivo" value={info.pdfLanguage}
              onChange={event => handleChange('pdfLanguage', event.target.value)}
              hint="Vale per i prossimi preventivi di questo cliente"
              options={[...(unknownLanguage ? [{ value: info.pdfLanguage, label: info.pdfLanguage }] : []), ...LANG_OPTIONS]} />
          </div>
        </section>
      </fieldset>

      <p className="sr-only" role="status">{announcement}</p>

      <div className="customer-form__bar">
        {saveError && <InlineStatus tone="danger" className="customer-form__save-error">{saveError}</InlineStatus>}
        <div className="customer-form__actions">
          {dirty && !isSaving && <span className="customer-form__dirty">Modifiche non salvate</span>}
          {onSaveAndQuote && !isEditing && <Button variant="outline" size="lg" className="customer-form__quote" disabled={isSaving}
            onClick={() => void save(onSaveAndQuote)}>Salva e fai il preventivo</Button>}
          <Button variant="ghost" className="customer-form__cancel" onClick={() => leave(onCancel)} disabled={isSaving}>Annulla</Button>
          <Button type="submit" size="lg" loading={isSaving}>
            {isSaving ? 'Salvataggio…' : isEditing ? 'Salva modifiche' : backLabel ? 'Salva e torna al preventivo' : 'Salva cliente'}
          </Button>
        </div>
      </div>
    </form>

    <Dialog open={pendingLeave !== null} onClose={() => setPendingLeave(null)} role="alertdialog" hideCloseButton
      title="Uscire senza salvare?" description="Le modifiche che hai fatto a questo cliente andranno perse."
      footer={<>
        <Button variant="danger-solid" onClick={() => { const action = pendingLeave; setPendingLeave(null); action?.(); }}>Esci senza salvare</Button>
        <Button data-autofocus onClick={() => setPendingLeave(null)}>Continua a modificare</Button>
      </>} />
  </div>;
};
