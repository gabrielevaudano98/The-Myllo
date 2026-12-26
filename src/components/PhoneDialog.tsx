import React, { useId, useRef, useState } from 'react';
import { Button, Dialog, TextField } from '../../components/ui';
import type { ClientInfo } from '../../types';
import { validCustomerPhone } from '../domain/customer';
import { logger } from '../services/logger';

/** The phone of the icon set with a plus: the number is missing and can be added here. */
export const PhonePlus: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384" />
    <path d="M18.5 2v7M15 5.5h7" />
  </svg>
);

/** One number for one customer, without opening the whole form. Mounted only while open. */
export const PhoneDialog: React.FC<{ client: ClientInfo; onClose: () => void; onSave: (info: ClientInfo) => Promise<void> | void }> = ({ client, onClose, onSave }) => {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const formId = useId();
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const value = phone.trim();
    if (!value || !validCustomerPhone(value)) {
      setError(value ? 'Il numero sembra troppo corto: inserisci almeno 5 cifre.' : 'Scrivi il numero di telefono.');
      field.current?.focus();
      return;
    }
    setSaving(true);
    try { await onSave({ ...client, phone: value }); onClose(); }
    catch (failure) {
      logger.warn('clients.phone_save_failed', { error: (failure as Error)?.name });
      setError('Numero non salvato. Riprova.');
      setSaving(false);
    }
  };
  return <Dialog open onClose={onClose} dismissible={!saving} title="Aggiungi telefono" description={client.name} variant="sheet" initialFocus={field}
    footer={<>
      <Button variant="outline" disabled={saving} onClick={onClose}>Annulla</Button>
      <Button type="submit" form={formId} disabled={saving}>Salva numero</Button>
    </>}>
    <form id={formId} noValidate onSubmit={event => void submit(event)}>
      <TextField ref={field} label="Telefono" type="tel" inputMode="tel" autoComplete="off" value={phone} error={error}
        onChange={event => { setPhone(event.target.value); setError(null); }} />
    </form>
  </Dialog>;
};
