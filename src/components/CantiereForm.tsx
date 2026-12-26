// New or edited cantiere (#62 C2). Presentational; the screen saves through useWorkSites.
import { useState } from 'react';
import { Button, InlineStatus, TextAreaField, TextField } from '../../components/ui';
import { buildCantiere, cantiereError, SITE_NAME_MAX, type CantiereDraft } from '../domain/workSites';
import { logger } from '../services/logger';
import type { Cantiere } from '../../types';
import '../styles/catalog.css';

export interface CantiereFormProps {
  clientId: string;
  /** Absent: a new cantiere. */
  site?: Cantiere;
  onSave: (site: Cantiere, isNew: boolean) => Promise<void>;
  onCancel: () => void;
  /** Only the Titolare deletes. */
  onRemove?: (site: Cantiere) => Promise<void>;
}

export function CantiereForm({ clientId, site, onSave, onCancel, onRemove }: CantiereFormProps) {
  const [draft, setDraft] = useState<CantiereDraft>(() => site
    ? { name: site.name, address: site.address, zip: site.zip ?? '', city: site.city ?? '', province: site.province ?? '', notes: site.notes ?? '' }
    : { name: '', address: '', zip: '', city: '', province: '', notes: '' });
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = (key: keyof CantiereDraft) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setDraft(previous => ({ ...previous, [key]: event.target.value })); setError(null);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setFailed(false);
    try { await action(); } catch (cause) { logger.warn('SITE_SAVE_FAILED', { error: (cause as Error)?.name }); setFailed(true); setBusy(false); }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const found = cantiereError(draft);
    setError(found);
    if (!found) void run(() => onSave(buildCantiere(draft, { clientId, previous: site }), !site));
  };
  return <form className="catalog__form" onSubmit={submit} noValidate>
    <TextField label="Nome" hint="Come lo chiami tu: «Casa al mare», «Ufficio»." optional value={draft.name} maxLength={SITE_NAME_MAX} onChange={set('name')} error={error ?? undefined} />
    <TextField label="Indirizzo" value={draft.address} maxLength={300} autoComplete="street-address" onChange={set('address')} />
    <div className="catalog__pair">
      <TextField label="CAP" value={draft.zip} maxLength={20} inputMode="numeric" autoComplete="postal-code" onChange={set('zip')} />
      <TextField label="Comune" value={draft.city} maxLength={120} autoComplete="address-level2" onChange={set('city')} />
      <TextField label="Provincia" value={draft.province} maxLength={10} onChange={set('province')} />
    </div>
    <TextAreaField label="Come si entra" hint="Piano, citofono, chiavi, parcheggio. Resta interno." optional rows={3} value={draft.notes} maxLength={4000} onChange={set('notes')} />
    {failed && <InlineStatus tone="danger">Non è stato possibile salvare su questo dispositivo. Riprova.</InlineStatus>}
    <div className="catalog__actions">
      <Button type="submit" loading={busy}>{site ? 'Salva' : 'Crea cantiere'}</Button>
      <Button variant="outline" onClick={onCancel} disabled={busy}>Annulla</Button>
      {site && onRemove && (confirming
        ? <Button variant="danger-solid" disabled={busy} onClick={() => { void run(() => onRemove(site)); }}>Sì, elimina</Button>
        : <Button variant="danger" disabled={busy} onClick={() => setConfirming(true)}>Elimina cantiere</Button>)}
    </div>
    {site && onRemove && confirming && <p className="catalog__muted">I preventivi restano: perdono solo il collegamento al cantiere. Le note del cantiere si eliminano. Se vuoi solo toglierlo dalla lista, archivialo.</p>}
  </form>;
}

export default CantiereForm;
