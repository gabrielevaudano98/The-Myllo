import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { ClientInfo } from '../types';
import { normalizeCustomerName, validCustomerName } from '../src/domain/customer';
import { matchKey } from '../src/domain/quote';
import { Button } from './Button';
import '../src/styles/customer-form.css';

interface ClientFormProps {
  initialData?: ClientInfo;
  existingClients?: readonly ClientInfo[];
  onSave: (info: ClientInfo) => void | Promise<void>;
  onCancel: () => void;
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
const readFields = (info?: ClientInfo): Fields => ({
  ...EMPTY_INFO,
  ...Object.fromEntries(Object.keys(EMPTY_INFO).map(key => [key, info?.[key as FieldName] || EMPTY_INFO[key as FieldName]])),
});
const validEmail = (email: string) => !email.trim() || /^[^\s@]+@[^\s@]+$/u.test(email.trim());
const sameValue = (first?: string, second?: string) =>
  Boolean(first?.trim() && second?.trim() && matchKey(first) === matchKey(second));
const phoneDigits = (phone?: string) => (phone || '').replace(/\D/g, '');

interface FieldProps {
  field: Exclude<FieldName, 'pdfLanguage'>;
  label: string;
  autoComplete?: string;
  type?: 'text' | 'tel' | 'email';
  value: string;
  onChange: (field: FieldName, value: string) => void;
  onBlur?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
  autoFocus?: boolean;
  invalid?: boolean;
  hint?: string;
  required?: boolean;
}

function Field({ field, label, autoComplete, type = 'text', value, onChange, onBlur, inputRef, autoFocus, invalid, hint, required }: FieldProps) {
  const id = `client-${field === 'taxId' ? 'tax' : field}`;
  return <div className="customer-form__field">
    <label htmlFor={id}>{label}{required && <span aria-hidden="true"> *</span>}</label>
    <input id={id} type={type} autoComplete={autoComplete} value={value}
      onChange={event => onChange(field, event.target.value)} onBlur={onBlur}
      aria-invalid={invalid || undefined} aria-describedby={hint ? `${id}-help` : undefined}
      required={required} ref={inputRef} autoFocus={autoFocus} />
    {hint && <p id={`${id}-help`} className={invalid ? 'customer-form__error' : 'customer-form__hint'}
      role={invalid ? 'alert' : undefined}>{hint}</p>}
  </div>;
}

interface OptionalSectionProps {
  id: string;
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

function OptionalSection({ id, title, summary, open, onToggle, children }: OptionalSectionProps) {
  return <section className="customer-form__section" aria-labelledby={`${id}-title`}>
    <h2>
      <button type="button" className="customer-form__disclosure" id={`${id}-title`}
        aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="customer-form__disclosure-copy">
          <span>{title}</span>
          <span className="customer-form__hint">{summary}</span>
        </span>
        <ChevronDown size={20} aria-hidden="true" />
      </button>
    </h2>
    <div id={id} className="customer-form__section-content" hidden={!open}>{children}</div>
  </section>;
}

export const ClientForm: React.FC<ClientFormProps> = ({ initialData, existingClients = [], onSave, onCancel }) => {
  const isEditing = !!initialData;
  const [initialFields, setInitialFields] = useState(() => readFields(initialData));
  const [info, setInfo] = useState(() => readFields(initialData));
  const [contactsOpen, setContactsOpen] = useState(Boolean(initialData?.email || initialData?.phone));
  const [addressOpen, setAddressOpen] = useState(Boolean(initialData?.address || initialData?.city || initialData?.zip || initialData?.province || initialData?.taxId));
  const [languageOpen, setLanguageOpen] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const submitting = useRef(false);
  // Keep the intended identity for retries in the same form. Persistence also
  // needs to reuse this identity; the form alone does not ensure server deduplication.
  const identity = useRef<Pick<ClientInfo, 'id' | 'createdAt'> | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const discardTrigger = useRef<HTMLElement | null>(null);
  const nameValid = validCustomerName(info.name);
  const emailError = emailTouched && !validEmail(info.email);
  const dirty = Object.keys(EMPTY_INFO).some(key => info[key as FieldName] !== initialFields[key as FieldName]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const handleChange = (field: FieldName, value: string) => setInfo(current => ({ ...current, [field]: value }));

  const closeDiscard = () => {
    cancelDialog.current?.close();
    discardTrigger.current?.focus();
  };
  const requestCancel = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (submitting.current) return;
    if (!dirty) { onCancel(); return; }
    discardTrigger.current = event.currentTarget;
    cancelDialog.current?.showModal();
    cancelDialog.current?.querySelector<HTMLButtonElement>('[data-continue-editing]')?.focus();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    setNameTouched(true);
    if (!nameValid) { nameInput.current?.focus(); return; }
    if (!validEmail(info.email)) {
      setEmailTouched(true);
      setContactsOpen(true);
      requestAnimationFrame(() => emailInput.current?.focus());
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
      await onSave(clientData);
      setInitialFields(info);
    } catch {
      setSaveError('Non è stato possibile salvare il cliente. Riprova.');
    } finally {
      submitting.current = false;
      setIsSaving(false);
    }
  };

  const digits = phoneDigits(info.phone);
  const duplicates = existingClients.filter(client => client.id !== initialData?.id && client.id !== identity.current?.id &&
    (sameValue(client.name, info.name) || sameValue(client.email, info.email) ||
      (digits.length >= 7 && phoneDigits(client.phone) === digits)));
  const languageLabel = LANG_OPTIONS.find(option => option.value === info.pdfLanguage)?.label || info.pdfLanguage;
  const unknownLanguage = !LANG_OPTIONS.some(option => option.value === info.pdfLanguage);
  const hasContacts = Boolean(info.email || info.phone);
  const hasAddress = Boolean(info.address || info.city || info.zip || info.province || info.taxId);

  return <div className="customer-form">
    <header className="customer-form__header">
      <div>
        <h1>{isEditing ? 'Modifica cliente' : 'Nuovo cliente'}</h1>
        <p>{isEditing ? 'Aggiorna i dati da usare nei preventivi.' : 'Basta un nome. Puoi completare i dati anche dopo.'}</p>
      </div>
      <Button variant="outline" aria-label="Chiudi" onClick={requestCancel} disabled={isSaving}>
        <X size={20} aria-hidden="true" />
      </Button>
    </header>

    <form onSubmit={handleSubmit} noValidate aria-busy={isSaving}>
      <fieldset disabled={isSaving} className="customer-form__fields">
        <Field field="name" label="Nome e cognome / Ragione sociale" autoComplete="name" required
          value={info.name} onChange={handleChange} onBlur={() => setNameTouched(true)}
          inputRef={nameInput} autoFocus invalid={nameTouched && !nameValid} hint="Inserisci un nome." />

      <div aria-live="polite">
        {duplicates.length > 0 && <p className="customer-form__notice">
          <strong>Possibile duplicato.</strong> {duplicates.length === 1
            ? 'Un cliente ha già questo nome o contatto.'
            : `${duplicates.length} clienti hanno già questo nome o contatto.`} Puoi salvare comunque.
        </p>}
      </div>
        <div className="customer-form__optional">
          <OptionalSection id="client-contacts" title="Contatti" summary={hasContacts ? 'Email e telefono · dati presenti' : 'Email e telefono · facoltativi'}
            open={contactsOpen} onToggle={() => setContactsOpen(open => !open)}>
            <div className="customer-form__grid">
              <Field field="phone" label="Telefono" type="tel" autoComplete="tel"
                value={info.phone} onChange={handleChange} />
              <Field field="email" label="Email" type="email" autoComplete="email" inputRef={emailInput}
                value={info.email} onChange={handleChange} onBlur={() => setEmailTouched(true)}
                invalid={emailError} hint={emailError ? 'Inserisci un indirizzo email valido, oppure lascia il campo vuoto.' : undefined} />
            </div>
          </OptionalSection>
          <OptionalSection id="client-address-details" title="Indirizzo e dati fiscali"
            summary={hasAddress ? 'Intestazione del preventivo · dati presenti' : 'Intestazione del preventivo · facoltativi'}
            open={addressOpen} onToggle={() => setAddressOpen(open => !open)}>
            <Field field="address" label="Indirizzo" autoComplete="street-address" value={info.address} onChange={handleChange} />
            <div className="customer-form__grid customer-form__locality">
              <Field field="city" label="Città" autoComplete="address-level2" value={info.city} onChange={handleChange} />
              <Field field="zip" label="CAP" autoComplete="postal-code" value={info.zip} onChange={handleChange} />
              <Field field="province" label="Provincia / Regione" autoComplete="address-level1" value={info.province} onChange={handleChange} />
            </div>
            <Field field="taxId" label="Codice fiscale / Identificativo fiscale" autoComplete="off"
              value={info.taxId} onChange={handleChange} />
          </OptionalSection>
          <OptionalSection id="client-pdf-preferences" title="Lingua dei preventivi" summary={languageLabel}
            open={languageOpen} onToggle={() => setLanguageOpen(open => !open)}>
            <div className="customer-form__field">
              <label htmlFor="client-language">Lingua PDF preferita</label>
              <select id="client-language" value={info.pdfLanguage}
                onChange={event => handleChange('pdfLanguage', event.target.value)}
                aria-describedby="client-language-help">
                {unknownLanguage && <option value={info.pdfLanguage}>{info.pdfLanguage}</option>}
                {LANG_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <p id="client-language-help" className="customer-form__hint">Sarà la lingua iniziale dei prossimi preventivi del cliente.</p>
            </div>
          </OptionalSection>
        </div>
      </fieldset>
      {saveError && <p role="alert" className="customer-form__error customer-form__save-error">{saveError}</p>}
      <footer className="customer-form__actions">
        <Button variant="secondary" onClick={requestCancel} disabled={isSaving}>Annulla</Button>
        <Button type="submit" disabled={!nameValid || isSaving}>
          {isSaving ? 'Salvataggio…' : isEditing ? 'Salva modifiche' : 'Crea cliente'}
        </Button>
      </footer>
    </form>

    <dialog ref={cancelDialog} className="customer-form__dialog" aria-labelledby="client-discard-title"
      aria-describedby="client-discard-description" onCancel={event => { event.preventDefault(); closeDiscard(); }}>
      <h2 id="client-discard-title">Scartare le modifiche?</h2>
      <p id="client-discard-description">I dati che hai inserito non verranno salvati.</p>
      <div className="customer-form__dialog-actions">
        <Button variant="danger" onClick={() => { cancelDialog.current?.close(); onCancel(); }}>Scarta modifiche</Button>
        <Button data-continue-editing onClick={closeDiscard}>Continua a modificare</Button>
      </div>
    </dialog>
  </div>;
};
